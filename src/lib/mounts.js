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

/** The paths of my network folders, to show them as such; empty without the service. */
export function useNetworkFolders(api, reloadKey = 0) {
  const [paths, setPaths] = useState(() => new Set());
  useEffect(() => {
    let live = true;
    (async () => {
      try {
        const service = await projectsClient(api);
        const list = service ? await service.mounts() : [];
        if (live && Array.isArray(list)) setPaths(new Set(list.map((m) => m?.path).filter(Boolean)));
      } catch {
        // The service failed or was slow: keep the folders already known rather than lose their icons.
      }
    })();
    return () => { live = false; };
  }, [api, reloadKey]);
  return paths;
}
