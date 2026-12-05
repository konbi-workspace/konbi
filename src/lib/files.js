// What the Files page does with one entry: download, attach to a new
// message, rename, delete. Pattern from Bulwark's Nextcloud plugin (AGPL-3.0).

import { DOWNLOAD_LIMIT } from './client.js';
import { SftpgoError, errorFromException, mailError } from './errors.js';
import { attachable, mimeType } from './attach.js';
import { baseName, cleanName, joinPath, parentPath } from './paths.js';
import { KEEP_DAYS, trashEntry } from './trash.js';
import { moveItem, removeItem } from './shared.js';

// What api.ui.downloadFile refuses: programs, scripts, pages a browser would open.
const BLOCKED_EXT = new Set('exe msi bat cmd com scr ps1 vbs vbe js jse wsf hta jar lnk app dmg pkg sh command html htm xhtml shtml svg mhtml xml'.split(' '));

export function canDownload(entry) {
  if (!entry || entry.isDir || (Number(entry.size) || 0) > DOWNLOAD_LIMIT) return false;
  const name = String(entry.name ?? '');
  const ext = name.includes('.') ? name.slice(name.lastIndexOf('.') + 1).toLowerCase() : '';
  return !BLOCKED_EXT.has(ext);
}

/** Save a file from SFTPGo to the user's computer. */
export async function downloadToComputer(api, client, entry, { signal } = {}) {
  if (!canDownload(entry)) throw new SftpgoError('forbidden', { detail: entry?.name });
  const bytes = await client.download(entry, { signal, limit: DOWNLOAD_LIMIT });
  try {
    await api.ui.downloadFile({ content: bytes, filename: entry.name, contentType: mimeType(entry.name) });
  } catch (err) {
    throw errorFromException(err, signal);
  }
}

/** Open a new message with the file attached. */
export async function attachToNewMessage(api, client, entry, { signal } = {}) {
  const bytes = await client.download(entry, { signal });
  const type = mimeType(entry.name);
  let blob;
  try { blob = await api.jmap.uploadBlob(bytes, entry.name, type); } catch (err) { throw mailError(err, signal); }
  return api.compose.open({ attachments: [{ blobId: blob.blobId, name: entry.name, type: blob.type || type, size: blob.size ?? bytes.byteLength }] });
}

/** Ask for a new name and rename. Resolves to the new path, or null when cancelled or unchanged. */
export async function renameEntry(api, client, entry) {
  const t = api.i18n.t;
  const answer = await api.ui.prompt({
    title: t('files.rename'), confirmLabel: t('files.rename'), cancelLabel: t('common.cancel'),
    fields: [{ name: 'name', label: t('files.newName'), value: entry.name, defaultValue: entry.name, required: true }],
  });
  const raw = String(answer?.name ?? '').trim();
  if (!raw || raw === entry.name) return null;
  const to = joinPath(parentPath(entry.path), cleanName(raw));
  // The file server would write over a file of that name.
  const others = (await client.names(parentPath(entry.path))).filter((n) => n !== entry.name);
  if (others.includes(baseName(to))) throw new SftpgoError('exists');
  return moveItem(api, client, entry.path, to);
}

/** Confirm, then move to the trash. Resolves to true when the entry is gone. */
export async function deleteEntry(api, client, entry) {
  const t = api.i18n.t;
  const ok = await api.ui.confirm({
    title: t(entry.isDir ? 'files.deleteFolderTitle' : 'files.deleteTitle', { name: entry.name }),
    message: t(entry.isDir ? 'files.deleteFolderText' : 'files.deleteText', { days: KEEP_DAYS }),
    confirmLabel: t('trash.move'), cancelLabel: t('common.cancel'), danger: true,
  });
  if (!ok) return false;
  try {
    await trashEntry(api, client, entry);
  } catch (err) {
    // No room, or the file server couldn't carry it over: deleting for good is the way out.
    if (!CANT_KEEP.has(err?.code)) throw err;
    const anyway = await api.ui.confirm({
      title: t('trash.failedTitle', { name: entry.name }), message: t('trash.failedText'),
      confirmLabel: t('trash.forever'), cancelLabel: t('common.cancel'), danger: true,
    });
    if (!anyway) return false;
    await removeItem(api, client, entry);
  }
  return true;
}

const CANT_KEEP = new Set(['quota', 'server']);

