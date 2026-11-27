// Shared folders (SPEC F18). The file server shows each one to a person at a path of their
// own, so it can be moved into one of their folders, but refuses to do that move itself,
// and to move or delete a folder holding one. konbi's service does the moves; here a
// refused move goes to it, and a refused delete says which shared folder is in the way.

import { SftpgoError } from './errors.js';
import { projectsClient, isInside } from './projects.js';
import { normalizePath } from './paths.js';

const REFUSED = new Set(['forbidden', 'rejected']);
const REASONS = { 'inside shared': 'shared_inside', 'keeps name': 'shared_name', exists: 'exists' };

/** Move or rename `path` to the full path `target`; resolves to the new path. */
export async function moveItem(api, client, path, target) {
  try {
    return await client.move(path, target);
  } catch (err) {
    if (!REFUSED.has(err?.code)) throw err;
    const service = await projectsClient(api);
    if (!service) throw err;
    const from = normalizePath(path); const to = normalizePath(target);
    let reason;
    try { reason = await service.moveShared(from, to); } catch { throw err; }
    if (!reason) { client.forget(); return to; }
    if (REASONS[reason]) throw new SftpgoError(REASONS[reason]);
    throw err; // "not shared" and the rest: the file server's own answer stands
  }
}

/** Delete a file or folder. */
export async function removeItem(api, client, entry) {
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
