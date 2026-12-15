// What the upload dialog and a drop on the page both do: send a file, or a folder with what is in it.
// Always the bytes, never the File: a File chosen or dropped in this null-origin frame is backed by a
// file on disk, and handing it to the host page (another process) makes Chrome kill the tab
// (RESULT_CODE_KILLED_BAD_MESSAGE).

import { UPLOAD_LIMIT } from './client.js';
import { SftpgoError } from './errors.js';
import { cleanName } from './paths.js';
import { planUpload } from './save.js';
import { freePath } from './transfer.js';
import { MOST_FILES, groupFolders, readEntries } from './upload-tree.js';

/** One file into `folder`, under a free name. Resolves to the path it got. */
export async function sendFile(client, folder, file, { signal, onProgress } = {}) {
  if (file.size > UPLOAD_LIMIT) throw new SftpgoError('too_large_upload', { detail: file.name });
  const dest = await planUpload(client, folder, cleanName(file.name));
  const bytes = await file.arrayBuffer();
  await client.upload(dest, bytes, { signal, onProgress: (loaded, total) => onProgress?.(loaded, total || file.size) });
  return dest;
}

/** Where a dropped folder goes, under a free name: the state `sendFolder` goes on from (Retry resumes there). */
export async function startFolder(client, folder, tree) {
  if (tree.files.length > MOST_FILES) throw new SftpgoError('too_many', { detail: tree.name });
  return { top: await freePath(client, folder, tree.name), next: 0, sent: 0, skipped: 0 };
}

/** A whole folder, keeping what is inside as it was. `onProgress(count, loaded)`: files done, bytes sent. */
export async function sendFolder(client, tree, at, { signal, onProgress } = {}) {
  if (!tree.files.length && !tree.empty.length) await client.mkdir(at.top);
  for (; at.next < tree.files.length; at.next += 1) {
    if (signal?.aborted) throw new SftpgoError('cancelled');
    const { file, path } = tree.files[at.next];
    if (file.size > UPLOAD_LIMIT) { at.skipped += 1; continue; }
    onProgress?.(at.next, at.sent);
    const bytes = await file.arrayBuffer();
    await client.upload(`${at.top}/${path}`, bytes, { signal, onProgress: (loaded) => onProgress?.(at.next, at.sent + loaded) });
    at.sent += file.size;
  }
  for (const path of tree.empty) await client.mkdir(`${at.top}/${path}`).catch((err) => { if (err?.code !== 'server') throw err; });   // already there
  return at;
}

/**
 * What a drop on the page brings, read at once (a drop's data goes with the event): the entries when
 * a folder came along, else the files.
 */
export function takeDrop(dataTransfer, entriesOf) {
  const entries = entriesOf(dataTransfer);
  return entries ? { entries } : { files: [...(dataTransfer?.files ?? [])] };
}

/**
 * Send a drop into `folder`, one at a time. Resolves to {sent, failed: [error], skipped}: a file or
 * folder that fails doesn't stop the others.
 */
export async function sendDrop(client, folder, taken, { signal } = {}) {
  const { items, empty } = taken.entries ? await readEntries(taken.entries) : { items: taken.files.map((file) => ({ file, path: file.name })), empty: [] };
  const { folders, loose } = groupFolders(items, empty);
  const out = { sent: 0, failed: [], skipped: 0 };
  for (const file of loose) {
    try { await sendFile(client, folder, file, { signal }); out.sent += 1; } catch (err) { out.failed.push(err); if (signal?.aborted) return out; }
  }
  for (const tree of folders) {
    try { const at = await startFolder(client, folder, tree); await sendFolder(client, tree, at, { signal }); out.sent += 1; out.skipped += at.skipped; } catch (err) { out.failed.push(err); if (signal?.aborted) return out; }
  }
  return out;
}
