// Talks to the user's SFTPGo (REST API v2, user scope) through the webmail's
// secret proxy. The proxy adds the X-SFTPGO-API-KEY header; this code never
// sees the key (SPEC §3, §4).

import { SftpgoError, errorFromException, errorFromResponse, isTransient } from './errors.js';
import { joinPath, normalizePath } from './paths.js';

export const CREDENTIAL = 'sftpgo';
/** Largest file taken in one piece through the proxy (its buffered limit is 25 MB). */
export const BUFFERED_LIMIT = 24 * 1024 * 1024;
const DIR_BIT = 2147483648; // Go's fs.ModeDir
const SYMLINK_BIT = 134217728; // fs.ModeSymlink

const wait = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

/**
 * One request through the proxy. Throws SftpgoError; returns the proxy result
 * when it went through. GETs are retried once on network errors, timeouts and
 * 429 (SPEC §8); other methods only when the user asks.
 */
export async function sftpgoRequest(api, url, init = {}, { sleep = wait, accept = [] } = {}) {
  const method = String(init.method ?? 'GET').toUpperCase();
  const attempts = method === 'GET' ? 2 : 1;
  for (let attempt = 1; ; attempt++) {
    let err;
    try {
      const res = await api.proxy.fetch(CREDENTIAL, url, init);
      if (init.signal?.aborted) throw new SftpgoError('cancelled');
      if (res && !res.proxyError && accept.includes(res.status)) return res;
      err = errorFromResponse(res);
      if (!err) return res;
    } catch (thrown) {
      err = errorFromException(thrown, init.signal);
    }
    if (attempt >= attempts || !isTransient(err)) throw err;
    await sleep(err.retryAfter ? Math.min(err.retryAfter, 10) * 1000 : 1000);
  }
}

export function parseJson(body) {
  if (body && typeof body === 'object') return body;
  try { return JSON.parse(String(body ?? '')); } catch { throw new SftpgoError('bad_answer'); }
}

/** A DirEntry from SFTPGo as the plugin uses it, or null for entries it skips. */
export function toEntry(dir, raw) {
  if (!raw || typeof raw.name !== 'string' || !raw.name || raw.name === '.' || raw.name === '..') return null;
  const mode = Number(raw.mode) || 0;
  const isDir = (mode & DIR_BIT) !== 0;
  const modified = Date.parse(raw.last_modified ?? '');
  return {
    name: raw.name,
    path: joinPath(dir, raw.name),
    isDir,
    isLink: (mode & SYMLINK_BIT) !== 0,
    size: isDir ? 0 : Number(raw.size) || 0,
    modified: Number.isFinite(modified) ? modified : 0,
  };
}

/** Folders first, then by name in the user's language. */
export function sortEntries(entries, locale) {
  const collator = new Intl.Collator(locale || undefined, { numeric: true, sensitivity: 'base' });
  return [...entries].sort((a, b) => (a.isDir === b.isDir ? collator.compare(a.name, b.name) : a.isDir ? -1 : 1));
}

/** A client for one SFTPGo server (an origin such as https://files.example.com). */
export function createClient(api, origin, opts = {}) {
  const base = `${origin}/api/v2/user`;
  return {
    origin,
    /** The files and folders in `path`, folders first. */
    async list(path = '/', { locale, signal } = {}) {
      const dir = normalizePath(path);
      const res = await sftpgoRequest(api, `${base}/dirs?path=${encodeURIComponent(dir)}`, { responseType: 'json', signal }, opts);
      const data = parseJson(res.body);
      if (!Array.isArray(data)) throw new SftpgoError('bad_answer', { detail: 'dirs' });
      return sortEntries(data.map((raw) => toEntry(dir, raw)).filter(Boolean), locale);
    },

    /** The names in `path`; an empty list when the folder doesn't exist yet. */
    async names(path) {
      try {
        return (await this.list(path)).map((e) => e.name);
      } catch (err) {
        if (err instanceof SftpgoError && err.code === 'not_found') return [];
        throw err;
      }
    },

    /** A file's bytes (Uint8Array). Files over BUFFERED_LIMIT are refused as too_large. */
    async download(entry, { signal, onProgress } = {}) {
      if ((Number(entry.size) || 0) > BUFFERED_LIMIT) throw new SftpgoError('too_large', { detail: entry.name });
      const res = await sftpgoRequest(api, `${base}/files?path=${encodeURIComponent(normalizePath(entry.path))}`, { responseType: 'arraybuffer', signal }, opts);
      const bytes = res.body instanceof Uint8Array ? res.body : new Uint8Array(res.body ?? new ArrayBuffer(0));
      onProgress?.(bytes.byteLength, bytes.byteLength);
      return bytes;
    },

    /** Writes `body` (ArrayBuffer, Uint8Array or Blob) to `path`, making missing folders. Overwrites. */
    async upload(path, body, { signal, onProgress } = {}) {
      const p = normalizePath(path);
      await sftpgoRequest(api, `${base}/files/upload?path=${encodeURIComponent(p)}&mkdir_parents=true`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/octet-stream' },
        body,
        responseType: 'text',
        signal,
        onProgress,
      }, opts);
      return p;
    },

    /** Makes a folder (and its parents). */
    async mkdir(path) {
      const p = normalizePath(path);
      await sftpgoRequest(api, `${base}/dirs?path=${encodeURIComponent(p)}&mkdir_parents=true`, { method: 'POST', responseType: 'text' }, opts);
      return p;
    },

    /** Renames or moves a file or folder to the full path `target`. */
    async move(path, target) {
      const from = normalizePath(path); const to = normalizePath(target);
      await sftpgoRequest(api, `${base}/file-actions/move?path=${encodeURIComponent(from)}&target=${encodeURIComponent(to)}`, { method: 'POST', responseType: 'text' }, opts);
      return to;
    },

    /** Deletes a file, or a folder with everything in it. */
    async remove(entry) {
      const p = normalizePath(entry.path);
      if (p === '/') throw new SftpgoError('bad_path');
      await sftpgoRequest(api, `${base}/${entry.isDir ? 'dirs' : 'files'}?path=${encodeURIComponent(p)}`, { method: 'DELETE', responseType: 'text' }, opts);
    },

    /** The SFTPGo web client page of a folder, for "Open in SFTPGo". */
    webUrl(folder = '/') {
      return `${origin}/web/client/files?path=${encodeURIComponent(normalizePath(folder))}`;
    },
  };
}
