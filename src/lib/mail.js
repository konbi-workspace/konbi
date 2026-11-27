// Photos and mail (SPEC F11-F13): attach photos to a message, share an album as a link
// in a message, save pictures from a message to Photos.

import { MAX_BUFFERED_BYTES } from './immich.js';
import { isMedia, uploadFiles } from './upload.js';

const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

/** "IMG_1234.HEIC" + preview -> "IMG_1234.jpg" (the preview is a JPEG). */
export function attachName(name, resized) {
  const base = String(name || 'photo').replace(/[\\/]/g, '_');
  return resized ? base.replace(/\.[^.]+$/, '') + '.jpg' : base;
}

/**
 * The bytes to attach for one asset: Immich's preview (a JPEG about 1440 px wide) when
 * resized, else the original; videos are always the original, refused over 25 MB.
 */
export async function assetForMail(immich, id, { resized = true, signal } = {}) {
  const info = await immich.asset(id);
  const video = info.type === 'VIDEO';
  if (resized && !video) {
    const bytes = await immich.thumbnail(id, 'preview', signal);
    return { bytes, name: attachName(info.originalFileName, true), type: 'image/jpeg' };
  }
  const size = Number(info?.exifInfo?.fileSizeInByte) || 0;
  if (size > MAX_BUFFERED_BYTES) { const e = new Error('too_large'); e.code = 'too_large'; e.name_ = info.originalFileName; throw e; }
  const bytes = await immich.original(id, signal);
  return { bytes, name: attachName(info.originalFileName, false), type: info.originalMimeType || (video ? 'video/mp4' : 'application/octet-stream') };
}

/** Upload each asset as a mail blob and hand it to the composer. Returns { attached, tooLarge }. */
export async function attachAssets(api, immich, composerId, ids, { resized = true, onProgress, signal } = {}) {
  let attached = 0; const tooLarge = [];
  for (let i = 0; i < ids.length; i++) {
    if (signal?.aborted) break;
    onProgress?.({ done: i, total: ids.length });
    let item;
    try { item = await assetForMail(immich, ids[i], { resized, signal }); }
    catch (err) { if (err.code === 'too_large') { tooLarge.push(err.name_ || ids[i]); continue; } throw err; }
    const blob = await api.jmap.uploadBlob(item.bytes, item.name, item.type);
    const ok = await api.composer.attach(composerId, { blobId: blob.blobId, name: item.name, type: blob.type || item.type, size: blob.size ?? item.bytes.byteLength });
    if (ok === false) break;
    attached++;
  }
  onProgress?.({ done: ids.length, total: ids.length });
  return { attached, tooLarge };
}

/** The HTML block a message gets for a shared album (or photos) link. */
export function linkBlockHtml(t, { title, url, count, expiresAt }, locale) {
  const until = expiresAt ? t('mail.until', { date: new Date(expiresAt).toLocaleDateString(locale || undefined, { dateStyle: 'long' }) }) : '';
  const meta = [t('app.count', { count }), until].filter(Boolean).join(' · ');
  return `<div style="border:1px solid #d0d7de;border-radius:8px;padding:12px 14px;margin:8px 0;max-width:460px">`
    + `<div style="font-weight:600;margin-bottom:4px">📷 <a href="${esc(url)}">${esc(title)}</a></div>`
    + `<div style="color:#57606a;font-size:13px">${esc(meta)}</div></div><p></p>`;
}

/** Pictures and videos of a message that can go to Photos (inline images too, but not tiny ones). */
export function mediaAttachments(email) {
  return (email?.attachments || []).filter((a) => isMedia(a) && !(a.inline && Number(a.size) < 20 * 1024));
}

/** Save attachments ({ emailId, blobId, name }) to Photos. Returns uploadFiles' result. */
export async function saveAttachments(api, immich, emailId, atts, opts = {}) {
  const files = atts.map((a) => ({
    name: a.name || 'attachment', type: a.type || '', size: Number(a.size) || 0, lastModified: Date.now(),
    arrayBuffer: async () => (await api.email.getAttachment(emailId, a.blobId)).data,
  }));
  return uploadFiles(immich, files, opts);
}
