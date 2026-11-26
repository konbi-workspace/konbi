// F3: a large file attached in the composer goes to SFTPGo instead, and a
// share link takes its place in the message.

import { UPLOAD_LIMIT } from './client.js';
import { SftpgoError } from './errors.js';
import { joinPath, normalizePath } from './paths.js';
import { planUpload } from './save.js';
import { linkBlock, shareEntries } from './shares.js';
import { storedAccount } from './connection.js';

const MB = 1024 * 1024;

/** The folder for today's offloaded files: <uploadFolder>/<YYYY-MM-DD>. */
export function offloadFolder(settings, now = new Date()) {
  const base = String(settings?.uploadFolder ?? '').trim() || 'Mail attachments';
  const pad = (x) => String(x).padStart(2, '0');
  const day = `${now.getFullYear()}-${pad(now.getMonth() + 1)}-${pad(now.getDate())}`;
  let root;
  try { root = normalizePath('/' + base); } catch { root = '/Mail attachments'; }
  return joinPath(root, day);
}

/** Whether to offer: on in the settings, connected, and at or above the size. */
export async function shouldOffer(api, file) {
  const settings = api.plugin?.settings ?? {};
  if (settings.offerLargeUpload === false || !file) return false;
  const threshold = Math.max(1, Number(settings.largeFileMb) || 10) * MB;
  if ((Number(file.size) || 0) < threshold) return false;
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
