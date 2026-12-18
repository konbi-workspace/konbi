// Lighter copies of the selected pictures, downloaded (SPEC F20): one as a file, several as a
// zip. The work is Drive's "Compress" (shared/photo-editor/src/tools.js), in the browser; the
// photos in Immich are never changed and nothing is uploaded.

import JSZip from 'jszip';
import { MAX_BUFFERED_BYTES } from './immich.js';
import { processImage } from '../../shared/photo-editor/src/tools.js';

/** The same as Drive's "Compress". */
export const DEFAULTS = { quality: '75', max: '2560' };
/** Pictures in one go: the zip is made in memory. */
export const MAX_PICTURES = 200;

const EXT_OF = { 'image/jpeg': 'jpg', 'image/webp': 'webp', 'image/png': 'png' };
// What a browser decodes; HEIC, RAW and TIFF are made from Immich's preview instead.
const DECODED = /\.(jpe?g|png|webp|bmp|avif)$/i;
const stem = (name) => String(name).replace(/\.[^./]+$/, '') || 'photo';

export const reducedName = (name, type) => `${stem(name)} (compressed).${EXT_OF[type] || 'jpg'}`;

/** `name`, or "name 2.jpg"… when `taken` already has it (case aside). */
export function freeName(name, taken) {
  const dot = name.lastIndexOf('.');
  let out = name;
  for (let n = 2; taken.has(out.toLowerCase()); n++) out = `${name.slice(0, dot)} ${n}${name.slice(dot)}`;
  taken.add(out.toLowerCase());
  return out;
}

/**
 * One asset's lighter copy: { name, bytes, type, how }, how being 'reduced', 'preview' (made
 * from Immich's preview, which is smaller than asked for) or 'kept' (already as light: the
 * original as it is). null for a video or a gif, which are left out.
 */
export async function reduceAsset(immich, id, options, { process = processImage } = {}) {
  const info = await immich.asset(id);
  const name = info.originalFileName || 'photo.jpg';
  if (info.type === 'VIDEO' || /\.gif$/i.test(name)) return null;
  const size = Number(info.exifInfo?.fileSizeInByte) || 0;
  if (DECODED.test(name) && size <= MAX_BUFFERED_BYTES) {
    const original = await immich.original(id);
    try {
      const out = await process(original, name, 'compress', options);
      if (out.bytes.byteLength < original.byteLength) return { name: reducedName(name, out.type), bytes: out.bytes, type: out.type, how: 'reduced' };
      return { name, bytes: original, type: info.originalMimeType || 'application/octet-stream', how: 'kept' };
    } catch (err) {
      if (err?.code !== 'image_decode') throw err;       // a browser without AVIF: the preview
    }
  }
  const preview = await immich.thumbnail(id, 'preview');
  const out = await process(preview, 'preview.jpg', 'compress', options);
  return { name: reducedName(name, out.type), bytes: out.bytes, type: out.type, how: 'preview' };
}

/**
 * The copies of `ids`, one at a time. Returns { file: { content, filename, contentType } | null,
 * made, preview, kept, skipped (videos and gifs), failed }.
 */
export async function reducePhotos(immich, ids, options, { zipName = 'photos.zip', onProgress, process } = {}) {
  const copies = [];
  const taken = new Set();
  const out = { file: null, made: 0, preview: 0, kept: 0, skipped: 0, failed: 0 };
  for (let i = 0; i < ids.length; i++) {
    onProgress?.({ done: i, total: ids.length });
    try {
      const copy = await reduceAsset(immich, ids[i], options, { process });
      if (!copy) { out.skipped++; continue; }
      if (copy.how === 'preview') out.preview++;
      if (copy.how === 'kept') out.kept++;
      copies.push({ ...copy, name: freeName(copy.name, taken) });
    } catch (err) {
      if (err?.code === 'auth' || err?.code === 'no_credential') throw err;
      out.failed++;
    }
  }
  out.made = copies.length;
  if (ids.length === 1 && copies.length === 1) {
    const [c] = copies;
    out.file = { content: c.bytes, filename: c.name, contentType: c.type };
  } else if (copies.length) {
    const zip = new JSZip();
    for (const c of copies) zip.file(c.name, c.bytes);    // stored: pictures don't compress further
    out.file = { content: await zip.generateAsync({ type: 'uint8array', compression: 'STORE' }), filename: zipName, contentType: 'application/zip' };
  }
  return out;
}
