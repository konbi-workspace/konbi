// Talks to the user's SFTPGo (REST API v2, user scope) through the webmail's
// secret proxy. The proxy adds the X-SFTPGO-API-KEY header; this code never
// sees the key (SPEC §3, §4).

import { SftpgoError, errorFromException, errorFromResponse, isTransient } from './errors.js';
import { createByteCache } from './cache.js';
import { normalizePath } from './paths.js';
import { isSyncMarker } from './sync.js';

export const CREDENTIAL = 'sftpgo';
/** Largest file taken in one piece through the proxy (its buffered limit is 25 MB). */
/** How long a folder listing is reused, in ms. */
export const LIST_TTL = 3000;
/** How long a folder listing may take, in ms. A network folder whose server is gone (a tunnel
 * left open with nobody behind it) would hold it for minutes, and with it one of the proxy's
 * eight places: past this it is cancelled and reported as not answering. */
export const LIST_LIMIT = 20000;
export const BUFFERED_LIMIT = 24 * 1024 * 1024;
/** Largest file taken at all: bigger than BUFFERED_LIMIT, it comes in pieces (Range). */
export const DOWNLOAD_LIMIT = 200 * 1024 * 1024;
export const PIECE = 16 * 1024 * 1024;
/** Largest upload through the proxy (its request body limit). SFTPGo's REST API has no chunked upload. */
export const UPLOAD_LIMIT = 100 * 1024 * 1024;
const DIR_BIT = 2147483648; // Go's fs.ModeDir
const SYMLINK_BIT = 134217728; // fs.ModeSymlink

const wait = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

/** A signal that fires when either does (AbortSignal.any, where the browser lacks it). */
function either(a, b) {
  if (!a) return b;
  if (typeof AbortSignal.any === 'function') return AbortSignal.any([a, b]);
  const both = new AbortController();
  const stop = () => both.abort();
  if (a.aborted || b.aborted) stop();
  a.addEventListener('abort', stop, { once: true });
  b.addEventListener('abort', stop, { once: true });
  return both.signal;
}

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
  // The name as it is, a leading dot too: joinPath is for names about to be made.
  let path;
  try { path = normalizePath(`${dir}/${raw.name}`); } catch { return null; }
  if (raw.name.includes('/')) return null;
  return {
    name: raw.name,
    path,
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
  const listings = new Map();
  const cache = createByteCache(opts.cache);
  const now = () => Date.now();
  return {
    origin,
    /** The files and folders in `path`, folders first. */
    async list(path = '/', { locale, signal, fresh = false } = {}) {
      const dir = normalizePath(path);
      // The page, the list and the tree ask for the same folder at once: share
      // one request (and its answer for a few seconds). Any change clears it.
      const key = `${dir}\n${locale ?? ''}`;
      const hit = !fresh && listings.get(key);
      if (hit && now() - hit.at < LIST_TTL) return hit.promise;
      const promise = (async () => {
        const limit = new AbortController();
        let late = false;
        const timer = setTimeout(() => { late = true; limit.abort(); }, opts.listLimit ?? LIST_LIMIT);
        let res;
        try {
          res = await sftpgoRequest(api, `${base}/dirs?path=${encodeURIComponent(dir)}`, { responseType: 'json', signal: either(signal, limit.signal) }, opts);
        } catch (err) {
          if (late && !signal?.aborted) throw new SftpgoError('no_answer', { detail: dir });
          throw err;
        } finally {
          clearTimeout(timer);
        }
        const data = parseJson(res.body);
        if (!Array.isArray(data)) throw new SftpgoError('bad_answer', { detail: 'dirs' });
        return sortEntries(data.map((raw) => toEntry(dir, raw)).filter((e) => e && !isSyncMarker(e.name)), locale);
      })();
      listings.set(key, { at: now(), promise });
      promise.catch(() => { if (listings.get(key)?.promise === promise) listings.delete(key); });
      return promise;
    },

    /** Forgets cached listings (after a change made elsewhere, or Refresh). */
    forget() { listings.clear(); cache.clear(); },

    /** The names in `path`; an empty list when the folder doesn't exist yet. */
    async names(path) {
      try {
        return (await this.list(path)).map((e) => e.name);
      } catch (err) {
        if (err instanceof SftpgoError && err.code === 'not_found') return [];
        throw err;
      }
    },

    /** A file's bytes (Uint8Array). Files over `limit` are refused as too_large; one over
     * BUFFERED_LIMIT (the proxy's limit for one answer) is fetched in pieces. */
    async download(entry, { signal, onProgress, limit = BUFFERED_LIMIT } = {}) {
      const size = Number(entry.size) || 0;
      if (size > limit) throw new SftpgoError('too_large', { detail: entry.name });
      const url = `${base}/files?path=${encodeURIComponent(normalizePath(entry.path))}`;
      const fetchBytes = async (headers) => {
        const res = await sftpgoRequest(api, url, { responseType: 'arraybuffer', signal, ...(headers ? { headers } : {}) }, opts);
        return { res, bytes: res.body instanceof Uint8Array ? res.body : new Uint8Array(res.body ?? new ArrayBuffer(0)) };
      };
      if (size <= BUFFERED_LIMIT) {
        const { bytes } = await fetchBytes();
        onProgress?.(bytes.byteLength, bytes.byteLength);
        return bytes;
      }
      const all = new Uint8Array(size);
      let stamp = null;
      for (let from = 0; from < size; from += PIECE) {
        if (signal?.aborted) throw new SftpgoError('cancelled');
        const to = Math.min(from + PIECE, size) - 1;
        const { res, bytes } = await fetchBytes({ Range: `bytes=${from}-${to}` });
        const header = (name) => Object.entries(res.headers ?? {}).find(([k]) => k.toLowerCase() === name)?.[1];
        const total = /\/(\d+)$/.exec(String(header('content-range') ?? ''))?.[1];
        const seen = String(header('last-modified') ?? '');
        // Pieces of two versions of a file would make a third that never existed.
        if (res.status !== 206 || bytes.byteLength !== to - from + 1 || (total && Number(total) !== size) || (stamp !== null && seen !== stamp)) {
          throw new SftpgoError('changed', { detail: entry.name });
        }
        stamp = seen;
        all.set(bytes, from);
        onProgress?.(to + 1, size);
      }
      return all;
    },

    /** download(), remembered for the previews: the same version of a file (path, date,
     * size) is fetched once. Never for what will be edited and saved back. */
    async read(entry, { signal, onProgress, limit = DOWNLOAD_LIMIT } = {}) {
      const size = Number(entry.size) || 0;
      const load = () => this.download(entry, { signal, onProgress, limit });
      if (!entry.modified || !size || size > cache.each) return load();
      // A shared request isn't cancelled by one of those waiting for it.
      return cache.get(`${normalizePath(entry.path)}\n${entry.modified}\n${size}`, () => this.download(entry, { limit }));
    },

    /** `length` bytes of a file from `from` (for a song's tags in a list). */
    async head(entry, length, { signal, from = 0 } = {}) {
      const url = `${base}/files?path=${encodeURIComponent(normalizePath(entry.path))}`;
      const last = Math.min(from + length, Number(entry.size) || from + length) - 1;
      const res = await sftpgoRequest(api, url, { responseType: 'arraybuffer', signal, headers: { Range: `bytes=${from}-${last}` } }, opts);
      const bytes = res.body instanceof Uint8Array ? res.body : new Uint8Array(res.body ?? new ArrayBuffer(0));
      return res.status === 206 ? bytes : bytes.subarray(from, last + 1);
    },

    /** A zip of files and folders, made by SFTPGo (Uint8Array). */
    async zip(paths, { signal } = {}) {
      const res = await sftpgoRequest(api, `${base}/streamzip`, {
        method: 'POST', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(paths.map((p) => normalizePath(p))), responseType: 'arraybuffer', signal,
      }, opts);
      return res.body instanceof Uint8Array ? res.body : new Uint8Array(res.body ?? new ArrayBuffer(0));
    },

    /** Writes `body` (ArrayBuffer, Uint8Array or Blob) to `path`, making missing folders. Overwrites. */
    async upload(path, body, { signal, onProgress } = {}) {
      listings.clear(); cache.clear();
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
      listings.clear(); cache.clear();
      const p = normalizePath(path);
      await sftpgoRequest(api, `${base}/dirs?path=${encodeURIComponent(p)}&mkdir_parents=true`, { method: 'POST', responseType: 'text' }, opts);
      return p;
    },

    /** Renames or moves a file or folder to the full path `target`. */
    async move(path, target) {
      listings.clear(); cache.clear();
      const from = normalizePath(path); const to = normalizePath(target);
      await sftpgoRequest(api, `${base}/file-actions/move?path=${encodeURIComponent(from)}&target=${encodeURIComponent(to)}`, { method: 'POST', responseType: 'text' }, opts);
      return to;
    },

    /** Copies a file or folder to the full path `target`. */
    async copy(path, target) {
      listings.clear(); cache.clear();
      const from = normalizePath(path); const to = normalizePath(target);
      await sftpgoRequest(api, `${base}/file-actions/copy?path=${encodeURIComponent(from)}&target=${encodeURIComponent(to)}`, { method: 'POST', responseType: 'text' }, opts);
      return to;
    },

    /** Deletes a file, or a folder with everything in it. */
    async remove(entry) {
      listings.clear(); cache.clear();
      const p = normalizePath(entry.path);
      if (p === '/') throw new SftpgoError('bad_path');
      await sftpgoRequest(api, `${base}/${entry.isDir ? 'dirs' : 'files'}?path=${encodeURIComponent(p)}`, { method: 'DELETE', responseType: 'text' }, opts);
    },

    /** Creates a share; resolves to { id, url }. SFTPGo answers with the id in Location only. */
    async createShare({ paths, name, description = '', password = '', expiresAt = 0, scope = 1, maxUses = 0 }) {
      const body = JSON.stringify({ name, description, scope, paths: paths.map(normalizePath), password, expires_at: expiresAt, max_tokens: Math.max(0, Math.floor(Number(maxUses) || 0)) });
      const res = await sftpgoRequest(api, `${base}/shares`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body, responseType: 'text' }, opts);
      const headers = res?.headers ?? {};
      const location = Object.entries(headers).find(([k]) => k.toLowerCase() === 'location')?.[1] ?? '';
      let id = String(location).split('/').pop();
      if (!id) {
        // No header through the proxy: the newest share with this name is ours.
        const mine = (await this.listShares()).filter((s) => s.name === name).sort((a, b) => b.created - a.created);
        id = mine[0]?.id;
      }
      if (!id || !/^[A-Za-z0-9_-]+$/.test(id)) throw new SftpgoError('bad_answer', { detail: 'share id' });
      return { id, url: this.shareUrl(id, scope) };
    },

    /** The user's shares, newest first. */
    async listShares() {
      const res = await sftpgoRequest(api, `${base}/shares?limit=500&order=DESC`, { responseType: 'json' }, opts);
      const data = parseJson(res.body);
      if (!Array.isArray(data)) throw new SftpgoError('bad_answer');
      return data.filter((s) => s && typeof s.id === 'string').map((s) => ({
        id: s.id, name: String(s.name ?? ''), description: String(s.description ?? ''),
        paths: Array.isArray(s.paths) ? s.paths.map(String) : [], scope: Number(s.scope) || 1,
        created: Number(s.created_at) || 0, expires: Number(s.expires_at) || 0, lastUse: Number(s.last_use_at) || 0,
        uses: Number(s.used_tokens) || 0, maxUses: Number(s.max_tokens) || 0,
        hasPassword: !!s.password, url: this.shareUrl(s.id, Number(s.scope) || 1),
      })).sort((a, b) => b.created - a.created);
    },

    async deleteShare(id) {
      await sftpgoRequest(api, `${base}/shares/${encodeURIComponent(id)}`, { method: 'DELETE', responseType: 'text' }, opts);
    },

    /** The public page of a share: download for read shares, upload for write shares. */
    shareUrl(id, scope = 1) {
      return `${origin}/web/client/pubshares/${encodeURIComponent(id)}${scope === 2 ? '/upload' : ''}`;
    },

    /** The SFTPGo web client page of a folder, for "Open in SFTPGo". */
    webUrl(folder = '/') {
      return `${origin}/web/client/files?path=${encodeURIComponent(normalizePath(folder))}`;
    },
  };
}
