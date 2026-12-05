// Drive's trash (SPEC F25): deleting moves the item into a hidden folder of the person's own
// files, where it stays KEEP_DAYS. The file server moves it there from a shared or network
// folder too. Each deletion has a folder of its own:
//   /.konbi-trash/<time>-<random>/info.json       where it was
//   /.konbi-trash/<time>-<random>/files/<name>    the item
// Only this plugin's deletions go there: other ways into the files (WebDAV) delete for good.

import { SftpgoError } from './errors.js';
import { isInside, projectsClient } from './projects.js';
import { baseName, normalizePath, parentPath } from './paths.js';
import { freePath } from './transfer.js';
import { networkRoots } from './shared.js';

export const TRASH = '/.konbi-trash';
export const KEEP_DAYS = 30;
const ID = /^(\d{13})-[a-z0-9]{6}$/;
const PURGED_KEY = 'drive.trashPurged';
const DAY = 24 * 60 * 60 * 1000;

const newId = (now) => `${now}-${Math.random().toString(36).slice(2, 8).padEnd(6, '0')}`;
/** When a deletion's folder was made, or 0 for a name that isn't one of ours. */
export const deletedAt = (id) => Number(ID.exec(id)?.[1] ?? 0);

/** A shared or network folder, or one that holds such a folder, isn't deleted: say which. */
async function refuseAttached(api, entry) {
  if (!entry.isDir) return;
  const path = normalizePath(entry.path);
  const mounts = await networkRoots(api);               // first: this one must be certain
  if (mounts.includes(path)) throw new SftpgoError('network_delete');
  const service = await projectsClient(api);
  if (!service) return;
  const answer = await service.shared().catch(() => []);
  const shared = Array.isArray(answer) ? answer : [];
  if (shared.some((s) => s.path === path)) throw new SftpgoError('shared_delete');
  const held = [...shared, ...mounts.map((p) => ({ path: p }))].find((s) => s.path && isInside(s.path, path));
  if (held) throw new SftpgoError('shared_held', { detail: held.name ?? baseName(held.path) });
}

/** Move a file or folder to the trash. Resolves to the deletion's id. */
export async function trashEntry(api, client, entry, { now = Date.now() } = {}) {
  const from = normalizePath(entry.path);
  if (from === '/') throw new SftpgoError('bad_path');
  await refuseAttached(api, { ...entry, path: from });
  const id = newId(now);
  const name = baseName(from);
  const files = `${TRASH}/${id}/files`;
  await client.mkdir(files);
  try {
    const info = { from, name, isDir: !!entry.isDir, size: Number(entry.size) || 0 };
    await client.upload(`${TRASH}/${id}/info.json`, new TextEncoder().encode(JSON.stringify(info)));
    await client.move(from, `${files}/${name}`);
  } catch (err) {
    // Nothing arrived: leave no empty deletion behind. Anything that did stays, to be restored.
    const there = await client.list(files, { fresh: true }).catch(() => null);
    if (there && !there.length) await client.remove({ path: `${TRASH}/${id}`, isDir: true }).catch(() => {});
    throw err;
  }
  return id;
}

async function readItem(client, folder) {
  const [inside, record] = await Promise.all([
    client.list(`${folder.path}/files`, { fresh: true }),
    client.download({ path: `${folder.path}/info.json`, name: 'info.json', size: 0 }).then((b) => JSON.parse(new TextDecoder().decode(b))).catch(() => null),
  ]);
  const entry = inside[0];
  if (!entry) return null;
  let from = `/${entry.name}`;                          // without its record: back to Home
  try { if (record?.from && baseName(record.from) === entry.name) from = normalizePath(record.from); } catch { /* not a path */ }
  return { id: folder.name, name: entry.name, from, isDir: entry.isDir, size: entry.isDir ? 0 : entry.size, deleted: deletedAt(folder.name), path: entry.path };
}

async function deletions(client) {
  try {
    return (await client.list(TRASH, { fresh: true })).filter((e) => e.isDir && deletedAt(e.name));
  } catch (err) {
    if (err instanceof SftpgoError && err.code === 'not_found') return [];
    throw err;
  }
}

/** What is in the trash, the latest first. */
export async function listTrash(client) {
  const folders = await deletions(client);
  const items = [];
  let next = 0;
  const worker = async () => {
    while (next < folders.length) {
      const folder = folders[next++];
      try { const item = await readItem(client, folder); if (item) items.push(item); }
      catch (err) { if (!(err instanceof SftpgoError && err.code === 'not_found')) throw err; }
    }
  };
  await Promise.all([worker(), worker(), worker(), worker()]);
  return items.sort((a, b) => b.deleted - a.deleted);
}

const drop = (client, id) => client.remove({ path: `${TRASH}/${id}`, isDir: true });

/** Make a folder and those above it, where they are missing. */
async function ensureFolder(client, path) {
  if (path === '/') return;
  try { await client.list(path, { fresh: true }); }
  catch (err) {
    if (!(err instanceof SftpgoError && err.code === 'not_found')) throw err;
    await client.mkdir(path);
  }
}

/** Put an item back where it was, under a free name. Resolves to its path. */
export async function restoreItem(client, item) {
  const folder = parentPath(item.from);
  await ensureFolder(client, folder);
  const to = await freePath(client, folder, item.name);
  await client.move(item.path, to);
  await drop(client, item.id).catch(() => {});          // an empty leftover: purged in its time
  return to;
}

/** Delete one item for good. */
export const destroyItem = (client, item) => drop(client, item.id);

/** Delete everything in the trash. */
export async function emptyTrash(client) {
  for (const folder of await deletions(client)) await drop(client, folder.name);
}

/** Delete what has been in the trash for more than KEEP_DAYS. Resolves to how many. */
export async function purgeTrash(client, { now = Date.now() } = {}) {
  const old = (await deletions(client)).filter((f) => now - deletedAt(f.name) > KEEP_DAYS * DAY);
  for (const folder of old) await drop(client, folder.name);
  return old.length;
}

/** purgeTrash, at most once a day; nothing runs on the server, so Drive does it when opened. */
export async function purgeDaily(api, client, { now = Date.now() } = {}) {
  const last = Number(await Promise.resolve(api.storage?.get(PURGED_KEY)).catch(() => 0)) || 0;
  if (now - last < DAY) return 0;
  const count = await purgeTrash(client, { now });
  await Promise.resolve(api.storage?.set(PURGED_KEY, now)).catch(() => {});
  return count;
}
