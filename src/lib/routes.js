// The SFTPGo app's places, all under one page (/apps/drive/files/...):
//   ''              home folder        'Projects/2026'  a folder (or a file in it)
//   '~shares[/id]'  share links        '~uploads[/id]'  upload links (request files)
//   '~edit/<path>'  a document open in EdenText
//   '~view/<path>'  a file previewed in place (text, Markdown, picture, PDF)
//   '~help'         Connect & apps: WebDAV/SFTP/FTP addresses, tools
//   '~sync'         Sync with my devices (Syncthing, SPEC F33)
//   '~people'       Folders shared with people and groups (SPEC F34)
//   '~tags/<id>'    What carries a tag (SPEC F42)
//   'Bullets'       the Bullets folder, open as a notebook (SilverBullet, SPEC F45);
//   '~bullets-files' the same folder as files
// "~" starts the link views; a top-level folder whose name starts with "~"
// is still reachable from its parent's list, just not by typing its URL.

import { mayLeave } from './leave.js';
import { normalizePath } from './paths.js';

export const PAGE_ID = 'files';
export const SECTIONS = { shares: '~shares', uploads: '~uploads', edit: '~edit', view: '~view', help: '~help', sync: '~sync', people: '~people', tags: '~tags', bulletsFiles: '~bullets-files' };
/** The top folder that opens as a notebook (bullets-view.js). */
export const BULLETS_PATH = '/Bullets';

/** What a page path shows: { kind: 'files', target } or { kind: 'shares'|'uploads', id }. */
export function parseRoute(path) {
  const p = String(path ?? '').replace(/^\/+/, '');
  const [first, second] = p.split('/');
  if (first === SECTIONS.shares) return { kind: 'shares', id: second || null };
  if (first === SECTIONS.uploads) return { kind: 'uploads', id: second || null };
  if (first === SECTIONS.help) return { kind: 'help' };
  if (first === SECTIONS.sync) return { kind: 'sync' };
  if (first === SECTIONS.people) return { kind: 'people' };
  if (first === SECTIONS.tags && second) return { kind: 'tags', id: second };
  if (first === SECTIONS.bulletsFiles) return { kind: 'files', target: BULLETS_PATH, plain: true };
  if (first === SECTIONS.edit || first === SECTIONS.view) {
    const kind = first === SECTIONS.edit ? 'edit' : 'view';
    try {
      const target = normalizePath('/' + p.split('/').slice(1).join('/'));
      if (target !== '/') return { kind, target };
    } catch { /* fall through to Home */ }
    return { kind: 'files', target: '/' };
  }
  let target = '/';
  try { target = normalizePath('/' + p); } catch { target = '/'; }
  if (target === BULLETS_PATH) return { kind: 'bullets', target };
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

/** The page path that previews a file. */
export function viewPath(path) {
  return `${SECTIONS.view}/${pagePath(path)}`;
}

/** Move the tab inside the app; false when the host couldn't. Unsaved changes are asked
 * about first (leave.js): staying is not a failure. */
export async function openRoute(api, path) {
  if (!(await mayLeave())) return true;
  try { return (await api.ui.openPage(PAGE_ID, path)) !== false; } catch { return false; }
}
