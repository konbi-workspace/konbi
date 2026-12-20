// Uploads to Immich (SPEC F7): duplicates skipped by checksum, files up to the proxy's
// 100 MB in one multipart request, bigger ones refused with a pointer to the phone app.

import { MAX_UPLOAD_BYTES } from './immich.js';

export const MEDIA_RE = /\.(jpe?g|png|gif|webp|heic|heif|avif|tiff?|bmp|dng|cr2|cr3|nef|arw|orf|rw2|raf|srw|mp4|mov|m4v|webm|mkv|avi|3gp|mts|m2ts)$/i;

export function isMedia(file) {
  return /^(image|video)\//.test(file?.type || '') || MEDIA_RE.test(file?.name || '');
}

export async function sha1Hex(bytes) {
  const d = await crypto.subtle.digest('SHA-1', bytes);
  return [...new Uint8Array(d)].map((b) => b.toString(16).padStart(2, '0')).join('');
}

/** multipart/form-data by hand: the proxy takes bytes and a Content-Type. */
export function multipart(parts, boundary = `----konbi${Math.random().toString(16).slice(2)}${Date.now()}`) {
  const enc = new TextEncoder();
  const chunks = [];
  const quote = (s) => String(s).replace(/["\r\n]/g, '_');
  for (const part of parts) {
    if (part.file) {
      chunks.push(enc.encode(`--${boundary}\r\nContent-Disposition: form-data; name="${quote(part.name)}"; filename="${quote(part.file.name)}"\r\nContent-Type: ${part.file.type || 'application/octet-stream'}\r\n\r\n`));
      chunks.push(part.file.bytes instanceof Uint8Array ? part.file.bytes : new Uint8Array(part.file.bytes));
      chunks.push(enc.encode('\r\n'));
    } else {
      chunks.push(enc.encode(`--${boundary}\r\nContent-Disposition: form-data; name="${quote(part.name)}"\r\n\r\n${part.value}\r\n`));
    }
  }
  chunks.push(enc.encode(`--${boundary}--\r\n`));
  const body = new Uint8Array(chunks.reduce((n, c) => n + c.byteLength, 0));
  let at = 0;
  for (const c of chunks) { body.set(c, at); at += c.byteLength; }
  return { body, contentType: `multipart/form-data; boundary=${boundary}` };
}

/**
 * Uploads files ({ name, type, size, lastModified, arrayBuffer() }). onProgress({ done,
 * total, name }). Returns { uploaded: [ids], duplicates: n, skipped: [{ name, reason }] }.
 * albumId: also added to that album (duplicates too).
 */
export async function uploadFiles(immich, files, { albumId, onProgress, signal } = {}) {
  const out = { uploaded: [], duplicates: 0, skipped: [], ids: [] };
  const list = [...files];
  let done = 0;
  for (const file of list) {
    if (signal?.aborted) break;
    onProgress?.({ done, total: list.length, name: file.name });
    if (!isMedia(file)) { out.skipped.push({ name: file.name, reason: 'type' }); done++; continue; }
    if (file.size > MAX_UPLOAD_BYTES) { out.skipped.push({ name: file.name, reason: 'size' }); done++; continue; }
    try {
      const bytes = new Uint8Array(await file.arrayBuffer());
      const checksum = await sha1Hex(bytes);
      const [check] = (await immich.uploadCheck([{ id: '0', checksum }]))?.results || [];
      if (check?.action === 'reject' && check.assetId) {
        out.duplicates++; out.ids.push(check.assetId);
      } else {
        const when = new Date(file.lastModified || Date.now()).toISOString();
        const { body, contentType } = multipart([
          { name: 'deviceAssetId', value: `konbi-${checksum}` },
          { name: 'deviceId', value: 'bulwark-photos' },
          { name: 'fileCreatedAt', value: when },
          { name: 'fileModifiedAt', value: when },
          { name: 'filename', value: file.name },
          { name: 'assetData', file: { name: file.name, type: file.type, bytes } },
        ]);
        const res = await immich.upload(body, contentType);
        if (res?.status === 'duplicate') out.duplicates++; else out.uploaded.push(res.id);
        out.ids.push(res.id);
      }
    } catch (err) {
      out.skipped.push({ name: file.name, reason: 'error', message: err?.message });
    }
    done++;
  }
  if (albumId && out.ids.length) await immich.addToAlbum(albumId, out.ids);
  onProgress?.({ done, total: list.length, name: '' });
  return out;
}
