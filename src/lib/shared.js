// Shared folders (SPEC F18). The file server shows each one to a person at a path of their
// own, so it can be moved into one of their folders, but refuses to do that move itself,
// and to move or delete a folder holding one. konbi's service does the moves; here a
// refused move goes to it, and a refused delete says which shared folder is in the way.

import { SftpgoError } from './errors.js';
import { projectsClient, isInside } from './projects.js';
import { normalizePath } from './paths.js';
import { confirmEnding } from './sharing.js';
import { reportMove } from './tags.js';

const REFUSED = new Set(['forbidden', 'rejected']);
const REASONS = { 'inside shared': 'shared_inside', 'keeps name': 'shared_name', exists: 'exists' };

/**
 * The paths of the person's network folders. The file server does let such a folder itself be
 * moved: it would carry everything off the other server and empty it there. So nothing is moved
 * or deleted while konbi's service, which knows them, doesn't answer.
 */
export async function networkRoots(api) {
  const service = await projectsClient(api);
  if (!service) return [];
  let list;
  try { list = await service.mounts(); }
  catch (err) {
    if (/HTTP 404/.test(String(err?.message))) return [];      // a service without network folders
    throw new SftpgoError('unreachable', { detail: 'network folders' });
  }
  if (!Array.isArray(list)) throw new SftpgoError('unreachable', { detail: 'network folders' });
  return list.map((m) => m?.path).filter(Boolean);
}

/** Move or rename `path` to the full path `target`; resolves to the new path. */
export async function moveItem(api, client, path, target) {
  if ((await networkRoots(api)).includes(normalizePath(path))) throw new SftpgoError('network_fixed');
  // A folder I share with people: moving it ends that (the file server follows the folder's place).
  if (!(await confirmEnding(api, normalizePath(path), 'move'))) throw new SftpgoError('cancelled');
  try {
    const moved = await client.move(path, target);
    await reportMove(api, normalizePath(path), normalizePath(target));       // its tags go along (F42)
    return moved;
  } catch (err) {
    if (!REFUSED.has(err?.code)) throw err;
    const service = await projectsClient(api);
    if (!service) throw err;
    const from = normalizePath(path); const to = normalizePath(target);
    let reason;
    try { reason = await service.moveShared(from, to); } catch { throw err; }
    if (!reason) { client.forget(); await reportMove(api, from, to); return to; }
    if (REASONS[reason]) throw new SftpgoError(REASONS[reason]);
    throw err; // "not shared" and the rest: the file server's own answer stands
  }
}

/** Delete a file or folder. */
export async function removeItem(api, client, entry) {
  // A network folder, or one holding it, isn't deleted: that could empty the other server.
  if (entry.isDir) {
    const path = normalizePath(entry.path);
    const mounts = await networkRoots(api);
    if (mounts.includes(path)) throw new SftpgoError('network_delete');
    const held = mounts.find((p) => isInside(p, path));
    if (held) throw new SftpgoError('shared_held', { detail: held.split('/').pop() });
    if (!(await confirmEnding(api, path, 'delete'))) throw new SftpgoError('cancelled');
  }
  try {
    await client.remove(entry);
  } catch (err) {
    if (!entry.isDir || !REFUSED.has(err?.code)) throw err;
    const service = await projectsClient(api);
    const list = service ? await service.shared().catch(() => []) : [];
    const path = normalizePath(entry.path);
    if (list.some((s) => s.path === path)) throw new SftpgoError('shared_delete');
    const held = list.find((s) => isInside(s.path, path));
    if (held) throw new SftpgoError('shared_held', { detail: held.name });
    throw err;
  }
}
