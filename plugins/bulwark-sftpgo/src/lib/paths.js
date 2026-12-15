// Paths inside the user's SFTPGo home. Every path the plugin sends goes
// through normalizePath, which rejects ".." instead of resolving it (SPEC §9).

import { SftpgoError } from './errors.js';

/** "/a/b" form: leading slash, no trailing slash, no empty or "." parts. Throws on "..". */
export function normalizePath(path) {
  const parts = String(path ?? '').split('/').filter((p) => p !== '' && p !== '.');
  if (parts.some((p) => p === '..')) throw new SftpgoError('bad_path', { detail: String(path) });
  if (parts.some((p) => /[\u0000-\u001f\u007f]/.test(p))) throw new SftpgoError('bad_path', { detail: 'control character' });
  return '/' + parts.join('/');
}

export function joinPath(dir, name) {
  return normalizePath(`${normalizePath(dir)}/${cleanName(name)}`);
}

export function parentPath(path) {
  const p = normalizePath(path);
  return p === '/' ? '/' : p.slice(0, p.lastIndexOf('/')) || '/';
}

export function baseName(path) {
  const p = normalizePath(path);
  return p === '/' ? '' : p.slice(p.lastIndexOf('/') + 1);
}

/**
 * A file name safe to create: no slashes or control characters, no leading
 * dots (hidden files, "..") and not empty. Keeps everything else, accents included.
 */
export function cleanName(name) {
  const cleaned = String(name ?? '')
    .replace(/[\u0000-\u001f\u007f]/g, '')
    .replace(/[/\\]/g, '-')
    .trim()
    .replace(/^\.+/, '')
    .trim()
    .slice(0, 255);
  return cleaned || 'file';
}

/** "name (2).ext" for the first n >= 2 not in `taken` (names, compared case-insensitively). */
export function uniqueName(name, taken) {
  const lower = new Set([...taken].map((n) => String(n).toLowerCase()));
  const clean = cleanName(name);
  if (!lower.has(clean.toLowerCase())) return clean;
  const dot = clean.lastIndexOf('.');
  const stem = dot > 0 ? clean.slice(0, dot) : clean;
  const ext = dot > 0 ? clean.slice(dot) : '';
  for (let n = 2; ; n++) {
    const candidate = `${stem} (${n})${ext}`;
    if (!lower.has(candidate.toLowerCase())) return candidate;
  }
}

/** The folders from the top down to `path`: [{ name: '', path: '/' }, { name: 'a', path: '/a' }, …]. */
export function breadcrumb(path) {
  const p = normalizePath(path);
  const crumbs = [{ name: '', path: '/' }];
  if (p === '/') return crumbs;
  let acc = '';
  for (const part of p.slice(1).split('/')) {
    acc += '/' + part;
    crumbs.push({ name: part, path: acc });
  }
  return crumbs;
}

/**
 * Inside a shared folder the trail starts at "Shared with me" (`shared: true`, which leads
 * to the shared folder itself), not at Home: [shared, the shared folder, its subfolders…].
 */
export function sharedBreadcrumb(path, sharedRoot) {
  const root = normalizePath(sharedRoot);
  const rest = normalizePath(path).slice(root.length).split('/').filter(Boolean);
  const crumbs = [{ name: '', path: root, shared: true }, { name: root.split('/').pop(), path: root }];
  let acc = root;
  for (const part of rest) { acc += '/' + part; crumbs.push({ name: part, path: acc }); }
  return crumbs;
}

/**
 * A breadcrumb that fits a toolbar: Home, "…" for the middle, the last `keep`
 * folders; names longer than `max` characters are shortened. "…" leads to the
 * folder just above the ones shown.
 */
export function compactBreadcrumb(path, { keep = 2, max = 28, sharedRoot = null } = {}) {
  const crumbs = sharedRoot ? sharedBreadcrumb(path, sharedRoot) : breadcrumb(path);
  const short = (c) => (c.name.length > max ? { ...c, name: c.name.slice(0, max - 1) + '…', full: c.name } : c);
  if (crumbs.length <= keep + 2) return crumbs.map(short);
  const hidden = crumbs.slice(1, crumbs.length - keep);
  return [crumbs[0], { name: '…', path: hidden[hidden.length - 1].path, collapsed: hidden.map((c) => c.name) }, ...crumbs.slice(-keep).map(short)];
}

/** The origin of an address the user or admin typed ("files.example.com" works), or null. */
export function originOf(value) {
  const raw = String(value ?? '').trim();
  if (!raw) return null;
  const withScheme = /^[a-z][a-z0-9+.-]*:\/\//i.test(raw) ? raw : `https://${raw}`;
  try {
    const url = new URL(withScheme);
    if (url.protocol !== 'https:' && url.protocol !== 'http:') return null;
    return url.origin;
  } catch {
    return null;
  }
}

/** "files.example.com" for "https://files.example.com". */
export function hostOf(origin) {
  try { return new URL(origin).host; } catch { return String(origin ?? ''); }
}
