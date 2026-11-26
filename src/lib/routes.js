// The SFTPGo app's places, all under one page (/apps/sftpgo/files/...):
//   ''              home folder        'Projects/2026'  a folder (or a file in it)
//   '~shares[/id]'  share links        '~uploads[/id]'  upload links (request files)
//   '~edit/<path>'  a document open in EdenText
// "~" starts the link views; a top-level folder whose name starts with "~"
// is still reachable from its parent's list, just not by typing its URL.

import { normalizePath } from './paths.js';

export const PAGE_ID = 'files';
export const SECTIONS = { shares: '~shares', uploads: '~uploads', edit: '~edit' };

/** What a page path shows: { kind: 'files', target } or { kind: 'shares'|'uploads', id }. */
export function parseRoute(path) {
  const p = String(path ?? '').replace(/^\/+/, '');
  const [first, second] = p.split('/');
  if (first === SECTIONS.shares) return { kind: 'shares', id: second || null };
  if (first === SECTIONS.uploads) return { kind: 'uploads', id: second || null };
  if (first === SECTIONS.edit) {
    try {
      const target = normalizePath('/' + p.split('/').slice(1).join('/'));
      if (target !== '/') return { kind: 'edit', target };
    } catch { /* fall through to Home */ }
    return { kind: 'files', target: '/' };
  }
  let target = '/';
  try { target = normalizePath('/' + p); } catch { target = '/'; }
  return { kind: 'files', target };
}

/** The page path (no leading slash, as the host passes it) for an SFTPGo path. */
export function pagePath(path) {
  const p = normalizePath(path);
  return p === '/' ? '' : p.slice(1);
}

/** The page path that opens a document in the editor. */
export function editPath(path) {
  return `${SECTIONS.edit}/${pagePath(path)}`;
}

/** Move the tab inside the app; false when the host couldn't. */
export async function openRoute(api, path) {
  try { return (await api.ui.openPage(PAGE_ID, path)) !== false; } catch { return false; }
}
