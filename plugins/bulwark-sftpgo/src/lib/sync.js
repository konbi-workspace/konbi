// Sync with my devices (SPEC F33): Syncthing keeps folders of Drive identical on a person's
// devices. konbi's service runs it; Drive shows the state and asks for the changes.

import { useEffect, useState } from 'react';
import { projectsClient } from './projects.js';

/** What Syncthing leaves in a synced folder; never shown in Drive (lists, search, sizes). */
const MARKERS = new Set(['.stfolder', '.stignore', '.stversions']);
export const isSyncMarker = (name) => MARKERS.has(name) || /^\.syncthing\..*\.tmp$/.test(name) || /^~syncthing~.*\.tmp$/.test(name);

/** Why the service refused, as a locale key's end. */
export const REASONS = {
  'bad device id': 'deviceId', 'bad name': 'name', 'device in use': 'deviceUse', 'too many devices': 'tooManyDevices',
  'too many folders': 'tooManyFolders', 'folder overlaps': 'overlap', 'not your own folder': 'notOwn', 'bad folder': 'notOwn', 'folder in use': 'folderInUse', 'not found': 'other',
};
export const reasonText = (t, reason) => t(`sync.error.${REASONS[reason] || 'other'}`);

/** A Syncthing device ID as one tidy line: 8 groups of 7. */
export const tidyId = (id) => String(id || '').toUpperCase().replace(/[^A-Z0-9]/g, '').replace(/(.{7})(?=.)/g, '$1-');

/** The synced folder that is `path` or holds it, from the service's listing. */
export const syncedFolder = (state, path) => (state?.folders || []).find((f) => f.path === path) || null;

/**
 * { available, state, reload() } for the page and the folder's button. `available` is false
 * (not null) when the server has no Syncthing or no konbi service: then nothing about sync shows.
 */
export function useSync(api, reloadKey = 0, { poll = 0 } = {}) {
  const [now, setNow] = useState({ available: null, state: null });
  const [again, setAgain] = useState(0);
  useEffect(() => {
    let live = true;
    let timer = null;
    const ask = async () => {
      try {
        const service = await projectsClient(api);
        const state = service ? await service.sync() : null;
        if (live) setNow({ available: !!state, state });
      } catch {
        if (live) setNow((n) => ({ available: false, state: n.state }));
      }
      if (live && poll) timer = setTimeout(ask, poll);
    };
    void ask();
    return () => { live = false; clearTimeout(timer); };
  }, [api, reloadKey, again, poll]);
  return { ...now, reload: () => setAgain((n) => n + 1) };
}

/** A synced folder's icon colour, in the menu and in the lists. */
export const SYNC_COLOR = 'color-mix(in srgb, var(--color-success) 80%, transparent)';

// The lists, the tree and the pickers all ask which folders are synced: one answer for a few seconds.
let known = null;
export const forgetSyncedPaths = () => { known = null; };

/** The Drive paths of my synced folders, to show them with their own icon; empty without Syncthing. */
export function useSyncedFolders(api, reloadKey = 0) {
  const [paths, setPaths] = useState(() => new Set());
  useEffect(() => {
    let live = true;
    (async () => {
      if (!known || Date.now() - known.at > 15000) {
        known = { at: Date.now(), promise: (async () => {
          try {
            const service = await projectsClient(api);
            const found = service ? await service.syncPaths() : null;
            return Array.isArray(found?.paths) ? found.paths : [];
          } catch { return []; }
        })() };
      }
      const list = await known.promise;
      if (live) setPaths(new Set(list));
    })();
    return () => { live = false; };
  }, [api, reloadKey]);
  return paths;
}
