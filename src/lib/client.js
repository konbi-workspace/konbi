// Talks to the user's SFTPGo (REST API v2, user scope) through the webmail's
// secret proxy. The proxy adds the X-SFTPGO-API-KEY header; this code never
// sees the key (SPEC §3, §4).

import { SftpgoError, errorFromException, errorFromResponse, isTransient } from './errors.js';
import { joinPath, normalizePath } from './paths.js';

export const CREDENTIAL = 'sftpgo';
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
  };
}
