// Tags (SPEC F42): coloured labels on files and folders, one's own or a group's. They are
// kept by konbi's Drive service; without it (or with an older one, or an older key) Drive
// shows nothing about tags. A tag gathers, it never gives access.

import { useEffect, useState } from 'react';
import { projectsClient } from './projects.js';
import { joinPath, parentPath } from './paths.js';

// The colours of konbi's illustrations (the corner shop on docs.konbi.cc).
export const TAG_COLORS = [
  ['red', '#f38ba8'], ['orange', '#fab387'], ['yellow', '#f9e2af'], ['green', '#a6e3a1'], ['teal', '#94e2d5'],
  ['blue', '#89b4fa'], ['purple', '#cba6f7'], ['pink', '#f5c2e7'], ['grey', '#7f849c'],
];

const NONE = { available: false, tags: [], groups: [] };

/** My tags and my groups': {available, tags: [{id, name, color, group, count}], groups}. */
export function useTags(api, reloadKey = 0) {
  const [state, setState] = useState(NONE);
  useEffect(() => {
    let live = true;
    (async () => {
      try {
        const service = await projectsClient(api);
        const list = service ? await service.tags() : null;
        if (live) setState(Array.isArray(list?.tags) ? { available: true, tags: list.tags, groups: list.groups || [] } : NONE);
      } catch {
        if (live) setState(NONE);
      }
    })();
    return () => { live = false; };
  }, [api, reloadKey]);
  return state;
}

/** Path → its tags, of what is in `folder`. */
export function useFolderTags(api, folder, all, reloadKey = 0) {
  const [found, setFound] = useState({ folder: null, items: {} });
  useEffect(() => {
    if (!all.available || !all.tags.length || !folder) { setFound({ folder: null, items: {} }); return undefined; }
    let live = true;
    (async () => {
      try {
        const service = await projectsClient(api);
        const answer = await service.tagsIn(folder);
        if (live) setFound({ folder, items: answer?.items || {} });
      } catch {
        if (live) setFound({ folder, items: {} });
      }
    })();
    return () => { live = false; };
  }, [api, folder, all, reloadKey]);
  const byId = new Map(all.tags.map((tag) => [tag.id, tag]));
  return new Map(Object.entries(found.folder === folder ? found.items : {})
    .map(([name, ids]) => [joinPath(folder, name), ids.map((id) => byId.get(id)).filter(Boolean)]));
}

/** Tell the service that Drive moved something. The move is done whatever it answers. */
export async function reportMove(api, from, to) {
  try { await (await projectsClient(api))?.tagMoved(from, to); } catch { /* the next look at the tag finds it */ }
}

export function tagError(t, reason) {
  const key = { exists: 'labels.error.exists', 'too many': 'labels.error.many', 'bad name': 'labels.error.name', 'not taggable': 'labels.error.network', 'not found': 'labels.error.gone' }[reason];
  return t(key || 'labels.error.other');
}

/** Path → Set of the tag ids it carries, for `items` ([{path}]). */
export async function carriedTags(service, items) {
  const carried = new Map(items.map((i) => [i.path, new Set()]));
  for (const folder of new Set(items.map((i) => parentPath(i.path)))) {
    const found = (await service.tagsIn(folder))?.items || {};
    for (const i of items) if (parentPath(i.path) === folder) carried.set(i.path, new Set(found[i.path.split('/').pop()] || []));
  }
  return carried;
}
