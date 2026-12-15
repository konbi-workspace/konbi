// Folders shared with people and groups of the directory (SPEC F34). konbi's service keeps
// them (infra sftpgo-hooks shares.py); the file server shows each one in the person's Drive
// like a group's shared folder, with the right they were given.

import { useEffect, useState } from 'react';
import { projectsClient } from './projects.js';
import { isInside } from './projects.js';

export const RIGHTS = ['r', 'rw'];

/** Why the service refused, as a locale key's end. */
export const REASONS = {
  'no such person': 'person', 'too many': 'tooMany', lost: 'lost', forbidden: 'forbidden', 'not found': 'gone',
  'bad right': 'other', 'bad member': 'other', 'bad request': 'other',
};
export const reasonText = (t, reason) => t(`people.error.${REASONS[reason] || 'other'}`);

/** {owned, received} for the person; null while it loads, and `available: false` without the service. */
export function useShares(api, reloadKey = 0) {
  const [state, setState] = useState({ available: true, data: null });
  useEffect(() => {
    let live = true;
    (async () => {
      try {
        const service = await projectsClient(api);
        const data = service ? await service.shares() : null;
        if (live) setState(data && Array.isArray(data.owned) ? { available: true, data } : { available: false, data: null });
      } catch {
        if (live) setState({ available: false, data: null });
      }
    })();
    return () => { live = false; };
  }, [api, reloadKey]);
  return state;
}

/** My shared folders that are `path` or inside it: moving, renaming or deleting that folder ends their sharing. */
export async function sharedInside(api, path) {
  try {
    const service = await projectsClient(api);
    const data = service ? await service.shares() : null;
    return (data?.owned || []).filter((s) => !s.lost && isInside(s.path, path));
  } catch {
    return [];                       // the service doesn't answer: the file server's own rules stand
  }
}

/** Ask before a move or delete that ends sharing; true to go on. */
export async function confirmEnding(api, path, verb) {
  const held = await sharedInside(api, path);
  if (!held.length) return true;
  const t = api.i18n.t;
  const people = new Set(held.flatMap((s) => s.members.map((m) => `${m.type}:${m.id}`))).size;
  return api.ui.confirm({
    title: t(`people.ends.${verb}`), message: t('people.ends.text', { name: held[0].name, count: held.length, people }),
    confirmLabel: t(`people.ends.${verb}Go`), cancelLabel: t('common.cancel'), danger: true,
  });
}
