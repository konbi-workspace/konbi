// The number on the Photos icon (SPEC F19): what was uploaded since the app was last
// open, mine and what others put in the albums shared with me. The upload date counts,
// not the date taken. "Last open" follows the account (synced settings).

import { getConnection, serverOf } from './connection.js';
import { createImmich } from './immich.js';
import { PAGE_ID } from './routes.js';

export const SEEN = 'seenAt';
export const EVERY = 5 * 60 * 1000;
export const WHILE_OPEN = 30 * 1000;
const MOST = 100;                       // the bar writes "99+" above 99

/** How many photos and videos arrived after `since`, each once, at most 100. */
export async function countNew(immich, since) {
  const ids = new Set();
  const add = async (where) => {
    const found = await immich.metadataSearch({ ...where, createdAfter: since, size: MOST });
    for (const asset of found?.assets?.items ?? []) ids.add(asset.id);
  };
  await add({});
  // One after another: the proxy takes few requests at once.
  for (const album of (await immich.albums(true)) ?? []) {
    if (ids.size >= MOST) break;
    await add({ albumIds: [album.id] });
  }
  return Math.min(ids.size, MOST);
}

/** The app is open: everything here has been seen. */
export async function markSeen(api, now = new Date()) {
  await api.storage.set(SEEN, now.toISOString(), { sync: true });
  await api.ui.setPageBadge(PAGE_ID, null);
}

/** One look at the server. A failure keeps what is shown. */
export async function refreshBadge(api, client) {
  try {
    const since = await api.storage.get(SEEN);
    if (!since) return await markSeen(api);       // first time: the whole library is not "new"
    const immich = client ?? await connected(api);
    if (!immich) return;
    const count = await countNew(immich, since);
    if (await api.storage.get(SEEN) !== since) return;   // opened while counting
    await api.ui.setPageBadge(PAGE_ID, count || null);
  } catch { /* the next look */ }
}

async function connected(api) {
  const conn = await getConnection(api, await serverOf(api));
  return conn ? createImmich(api, conn.origin) : null;
}
