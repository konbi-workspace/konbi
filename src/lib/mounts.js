// Network folders (SPEC F23): folders of another SFTP server that a person adds to their own
// Drive, in Settings. konbi's service creates them; the file server keeps the password or key
// and does the connecting. Nothing of it is kept in the plugin.

import { useEffect, useState } from 'react';
import { projectsClient } from './projects.js';

/** A network folder's icon colour, in the menu and in the lists alike. */
export const NETWORK_COLOR = 'color-mix(in srgb, var(--color-info) 80%, transparent)';

/** Why the service refused, as a locale key's end. */
export const REASONS = {
  'bad name': 'name', 'bad host': 'host', 'bad port': 'port', 'bad username': 'username', 'password or key': 'secret',
  'bad key': 'key', 'bad path': 'path', 'private address': 'private', unreachable: 'unreachable', refused: 'refused',
  exists: 'exists', 'too many': 'tooMany',
};

export const reasonText = (t, reason) => t(`network.error.${REASONS[reason] || 'other'}`);

const KEPT = 'network-folders';
const AGAIN = [2000, 5000, 15000, 60000];                 // after a failed or unanswered reading
let known = null;                                         // the last list read, by any view of this frame

/**
 * The paths of my network folders, to show them as such; empty without the service. The last
 * list read is kept (this frame and the browser), so a slow or failed reading never turns them
 * into plain folders; one that fails is tried again.
 */
export function useNetworkFolders(api, reloadKey = 0) {
  const [paths, setPaths] = useState(() => known ?? new Set());
  useEffect(() => {
    let live = true;
    let timer = null;
    let read = false;
    void Promise.resolve(api.storage?.get(KEPT)).then((kept) => {
      if (live && !read && Array.isArray(kept)) setPaths(new Set(kept));
    }).catch(() => {});
    const ask = async (tried) => {
      try {
        const service = await projectsClient(api);
        if (!service) throw new Error('not connected');
        const list = await service.mounts();
        if (!Array.isArray(list)) throw new Error('not a list');
        read = true;
        const next = list.map((m) => m?.path).filter(Boolean);
        known = new Set(next);
        void Promise.resolve(api.storage?.set(KEPT, next)).catch(() => {});
        if (live) setPaths(known);
      } catch {
        if (live && tried < AGAIN.length) timer = setTimeout(() => void ask(tried + 1), AGAIN[tried]);
      }
    };
    void ask(0);
    return () => { live = false; clearTimeout(timer); };
  }, [api, reloadKey]);
  return paths;
}

/** For tests: forget the list kept in this frame. */
export const forgetNetworkFolders = () => { known = null; };
