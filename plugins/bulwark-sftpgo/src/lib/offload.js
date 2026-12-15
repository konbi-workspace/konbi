// F3: a large file attached in the composer goes to SFTPGo instead, and a
// share link takes its place in the message.

import { UPLOAD_LIMIT } from './client.js';
import { SftpgoError } from './errors.js';
import { joinPath } from './paths.js';
import { planUpload } from './save.js';
import { linkBlock, shareEntries } from './shares.js';
import { storedAccount } from './connection.js';

/** From this size on, an attachment is offered as a link. */
export const LARGE_FILE = 10 * 1024 * 1024;
const FOLDER = '/Mail attachments';

/** The folder for today's offloaded files: Mail attachments/<YYYY-MM-DD>. */
export function offloadFolder(now = new Date()) {
  const pad = (x) => String(x).padStart(2, '0');
  return joinPath(FOLDER, `${now.getFullYear()}-${pad(now.getMonth() + 1)}-${pad(now.getDate())}`);
}

/** Whether to offer: a large file, and Drive connected. */
export async function shouldOffer(api, file) {
  if (!file || (Number(file.size) || 0) < LARGE_FILE) return false;
  const account = await storedAccount(api).catch(() => null);
  return !!account?.connected;
}

/** Upload, share, and build what replaces the attachment. */
export async function offloadFile(api, client, file, { share, folder, onProgress, signal }) {
  if (file.size > UPLOAD_LIMIT) throw new SftpgoError('too_large_upload', { detail: file.name });
  const path = await planUpload(client, folder, file.name);
  await client.upload(path, file, { onProgress, signal });
  const [link] = await shareEntries(client, [{ path, name: file.name, size: file.size }], share);
  const block = linkBlock(api.i18n.t, [link], api.i18n.getLocale?.());
  return { externalAttachment: true, html: block.html, text: block.text, path, url: link.url };
}
