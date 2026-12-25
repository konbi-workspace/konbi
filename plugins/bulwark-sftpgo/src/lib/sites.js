// Folders that feed a website (the server's SITE_FOLDERS): shown with a globe, as synced
// folders are shown with their own icon.
import { useEffect, useState } from 'react';
import { projectsClient } from './projects.js';

export const SITE_COLOR = 'color-mix(in srgb, var(--color-primary) 85%, transparent)';

// The list and the tree both ask: one answer for a few seconds.
let known = null;
export const forgetSitePaths = () => { known = null; };

/** `folders` with those that feed a website first; each half keeps its order. */
export const sitesFirst = (folders, sites) => [...folders].sort((a, b) => sites.has(b.path) - sites.has(a.path));

/** The Drive paths of the folders that feed a website; empty when the server names none. */
export function useSiteFolders(api, reloadKey = 0) {
  const [paths, setPaths] = useState(() => new Set());
  useEffect(() => {
    let live = true;
    (async () => {
      if (!known || Date.now() - known.at > 15000) {
        known = { at: Date.now(), promise: (async () => {
          try {
            const service = await projectsClient(api);
            const found = service ? await service.sitePaths() : null;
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
