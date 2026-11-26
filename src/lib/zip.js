// Zip and unzip in Drive (SPEC F12). Compressing is done by SFTPGo itself
// (/user/streamzip, folders included); extracting happens here in the browser,
// then each file is uploaded into a new folder next to the zip.

import { SftpgoError } from './errors.js';

export const isZip = (entry) => !entry.isDir && /\.zip$/i.test(entry.name || '');

/** "report.pdf" -> "report.pdf.zip"; "Photos" -> "Photos.zip". */
export const zipName = (name) => `${name}.zip`;

/** "archive.zip" -> "archive" (the folder it extracts into). */
export const extractFolderName = (name) => name.replace(/\.zip$/i, '') || 'archive';

// Guards against zip bombs and runaway archives.
export const MAX_ENTRIES = 5000;
export const MAX_TOTAL = 512 * 1024 * 1024;

/**
 * A safe relative path for an entry name, or null to skip it: backslashes become
 * slashes, no absolute paths, no "..", no empty parts, no macOS junk.
 */
export function safeEntryPath(name) {
  const parts = String(name).replace(/\\/g, '/').split('/').filter((p) => p && p !== '.');
  if (!parts.length || parts.some((p) => p === '..')) return null;
  if (parts[0] === '__MACOSX' || parts[parts.length - 1] === '.DS_Store') return null;
  return parts.join('/');
}

/**
 * The files of a zip: [{ path, size }] with `read()` giving the bytes, plus the
 * folders (also empty ones). Stored and deflated entries; ZIP64 and encrypted
 * archives are refused with zip_failed.
 */
export function readZip(bytes) {
  const data = bytes instanceof Uint8Array ? bytes : new Uint8Array(bytes);
  const view = new DataView(data.buffer, data.byteOffset, data.byteLength);
  let eocd = -1;
  for (let i = data.length - 22; i >= Math.max(0, data.length - 65557); i--) {
    if (view.getUint32(i, true) === 0x06054b50) { eocd = i; break; }
  }
  if (eocd < 0) throw new SftpgoError('zip_failed', { detail: 'not a zip file' });
  const count = view.getUint16(eocd + 10, true);
  let at = view.getUint32(eocd + 16, true);
  if (count === 0xffff || at === 0xffffffff) throw new SftpgoError('zip_failed', { detail: 'ZIP64 is not supported' });
  if (count > MAX_ENTRIES) throw new SftpgoError('zip_failed', { detail: `more than ${MAX_ENTRIES} entries` });
  const utf8 = new TextDecoder();
  const latin = new TextDecoder('latin1');
  const files = []; const folders = new Set(); let total = 0;
  for (let n = 0; n < count; n++) {
    if (at + 46 > data.length || view.getUint32(at, true) !== 0x02014b50) throw new SftpgoError('zip_failed', { detail: 'damaged archive' });
    const flags = view.getUint16(at + 8, true);
    const method = view.getUint16(at + 10, true);
    const csize = view.getUint32(at + 20, true);
    const size = view.getUint32(at + 24, true);
    const nameLen = view.getUint16(at + 28, true);
    const extraLen = view.getUint16(at + 30, true);
    const commentLen = view.getUint16(at + 32, true);
    const local = view.getUint32(at + 42, true);
    const rawName = data.subarray(at + 46, at + 46 + nameLen);
    const name = (flags & 0x800 ? utf8 : (/[\x80-\xff]/.test(latin.decode(rawName)) ? utf8 : latin)).decode(rawName);
    at += 46 + nameLen + extraLen + commentLen;
    if (flags & 1) throw new SftpgoError('zip_failed', { detail: 'password-protected archives are not supported' });
    const path = safeEntryPath(name);
    if (!path) continue;
    if (name.endsWith('/') || name.endsWith('\\')) { folders.add(path); continue; }
    total += size;
    if (total > MAX_TOTAL) throw new SftpgoError('zip_failed', { detail: 'content larger than 512 MB' });
    if (method !== 0 && method !== 8) throw new SftpgoError('zip_failed', { detail: `compression method ${method} is not supported` });
    const parts = path.split('/'); for (let i = 1; i < parts.length; i++) folders.add(parts.slice(0, i).join('/'));
    files.push({
      path, size,
      read: async () => {
        const start = local + 30 + view.getUint16(local + 26, true) + view.getUint16(local + 28, true);
        const raw = data.subarray(start, start + csize);
        if (method === 0) return raw.slice();
        const out = new Uint8Array(await new Response(new Blob([raw]).stream().pipeThrough(new DecompressionStream('deflate-raw'))).arrayBuffer());
        if (out.byteLength !== size) throw new SftpgoError('zip_failed', { detail: `damaged entry ${path}` });
        return out;
      },
    });
  }
  return stripCommonFolders({ files, folders: [...folders].sort() });
}

/**
 * Drops the leading folders every entry shares, so "Box.zip" holding
 * "home/Box/a.txt" extracts as "a.txt" into the new "Box" folder.
 */
export function stripCommonFolders(zip) {
  const split = zip.files.map((f) => f.path.split('/'));
  if (!split.length) return zip;
  let n = 0;
  for (;;) {
    const seg = split[0][n];
    if (split.some((s) => s.length <= n + 1 || s[n] !== seg)) break;
    n += 1;
  }
  if (!n) return zip;
  const cut = (p) => p.split('/').slice(n).join('/');
  return {
    files: zip.files.map((f) => ({ ...f, path: cut(f.path) })),
    folders: zip.folders.filter((d) => d.split('/').length > n).map(cut),
  };
}

/** `folder` + a relative "a/b/c.txt", segment by segment. */
export const joinRelative = (folder, rel) => rel.split('/').reduce((acc, seg) => `${acc === '/' ? '' : acc}/${seg}`, folder);
