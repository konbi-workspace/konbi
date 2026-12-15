// Copying, moving and duplicating files and folders (SPEC F26). Nothing is ever written over:
// a name that is taken gets " (2)". The file server does the copying and the moving.

import { SftpgoError } from './errors.js';
import { isInside } from './projects.js';
import { baseName, normalizePath, parentPath } from './paths.js';
import { moveItem } from './shared.js';

/** A free path for `name` in `folder`, the name kept as it is (a leading dot too). */
export async function freePath(client, folder, name) {
  const taken = new Set((await client.names(folder)).map((n) => n.toLowerCase()));
  const dot = name.lastIndexOf('.');
  const stem = dot > 0 ? name.slice(0, dot) : name;
  const ext = dot > 0 ? name.slice(dot) : '';
  let candidate = name;
  for (let n = 2; taken.has(candidate.toLowerCase()); n++) candidate = `${stem} (${n})${ext}`;
  return normalizePath(`${folder}/${candidate}`);
}

/** Whether `entry` can't go into `folder`: itself, or something inside it. */
export const intoItself = (entry, folder) => isInside(normalizePath(folder), normalizePath(entry.path));

/** A copy of `entry` in `folder` (beside it: a duplicate). Resolves to the copy's path. */
export async function copyInto(client, entry, folder) {
  if (entry.isDir && intoItself(entry, folder)) throw new SftpgoError('into_itself', { detail: entry.name });
  const to = await freePath(client, folder, baseName(entry.path));
  await client.copy(entry.path, to);
  return to;
}

/** Move `entry` into `folder`. Resolves to its new path, or null when it is there already. */
export async function moveInto(api, client, entry, folder) {
  if (parentPath(entry.path) === normalizePath(folder)) return null;
  if (intoItself(entry, folder)) throw new SftpgoError('into_itself', { detail: entry.name });
  return moveItem(api, client, entry.path, await freePath(client, folder, baseName(entry.path)));
}

/** Do `act` for each entry, one at a time, going on past failures: {done, failed: [{entry, error}]}. */
export async function forEachEntry(entries, act) {
  const result = { done: 0, failed: [] };
  for (const entry of entries) {
    try { await act(entry); result.done += 1; }
    catch (error) {
      result.failed.push({ entry, error });
      if (error?.code === 'auth' || error?.code === 'not_connected') break;      // the rest would fail the same way
    }
  }
  return result;
}
