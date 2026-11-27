// "Add to Photos" (konbi Photos, bulwark-immich SPEC F10): copies a picture or video
// from Drive into the person's Immich library. Drive has its own upload-only Immich key
// (credential "immich", given automatically by konbi's provisioning service).

import { multipart } from './pdf.js';

export const PHOTOS_CREDENTIAL = 'immich';
export const MAX_PHOTOS_UPLOAD = 100 * 1024 * 1024;
const MEDIA_RE = /\.(jpe?g|png|gif|webp|heic|heif|avif|tiff?|bmp|dng|cr2|cr3|nef|arw|orf|rw2|raf|srw|mp4|mov|m4v|webm|mkv|avi|3gp|mts|m2ts)$/i;

export function isPhotoOrVideo(entry) {
  return !!entry && !entry.isDir && MEDIA_RE.test(entry.name || '');
}

/** The Photos server, when Bulwark has a key for it, else null. */
export async function photosOrigin(api) {
  let list = [];
  try { list = await api.proxy.accounts(); } catch { return null; }
  const a = Array.isArray(list) ? list.find((x) => x.credentialId === PHOTOS_CREDENTIAL) : null;
  return a?.connected && a.origin ? a.origin : null;
}

async function sha1Hex(bytes) {
  const d = await crypto.subtle.digest('SHA-1', bytes);
  return [...new Uint8Array(d)].map((b) => b.toString(16).padStart(2, '0')).join('');
}

async function immich(api, url, init) {
  const res = await api.proxy.fetch(PHOTOS_CREDENTIAL, url, { responseType: 'text', ...init });
  if (res?.proxyError) throw new Error(res.proxyError);
  if (!res || res.status >= 400) {
    let msg = `HTTP ${res?.status}`;
    try { const b = JSON.parse(res.body); if (b.message) msg = String(b.message); } catch { /* keep */ }
    throw new Error(msg);
  }
  return res.body ? JSON.parse(res.body) : null;
}

/** Uploads one file's bytes. Resolves 'added' or 'duplicate'. */
export async function addToPhotos(api, origin, entry, bytes) {
  const root = `${String(origin).replace(/\/+$/, '')}/api`;
  const data = bytes instanceof Uint8Array ? bytes : new Uint8Array(bytes);
  const checksum = await sha1Hex(data);
  const check = await immich(api, `${root}/assets/bulk-upload-check`, {
    method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ assets: [{ id: '0', checksum }] }),
  });
  if (check?.results?.[0]?.action === 'reject') return 'duplicate';
  const when = new Date(entry.modTime || entry.mtime || Date.now()).toISOString();
  const { body, contentType } = multipart([
    { name: 'deviceAssetId', value: `konbi-${checksum}` },
    { name: 'deviceId', value: 'bulwark-drive' },
    { name: 'fileCreatedAt', value: when },
    { name: 'fileModifiedAt', value: when },
    { name: 'filename', value: entry.name },
    { name: 'assetData', file: { name: entry.name, type: 'application/octet-stream', bytes: data } },
  ]);
  const res = await immich(api, `${root}/assets`, { method: 'POST', headers: { 'Content-Type': contentType }, body });
  return res?.status === 'duplicate' ? 'duplicate' : 'added';
}
