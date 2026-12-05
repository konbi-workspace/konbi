// Going through a folder's files (SPEC F19): which key means what, which file is next,
// and which files are worth fetching ahead.

import { previewKind } from './preview.js';

/** The file `step` places from `path` among the files (folders are skipped); null at an
 * end, or when `path` isn't there. */
export function neighbour(entries, path, step) {
  const files = entries.filter((e) => !e.isDir);
  const at = files.findIndex((e) => e.path === path);
  return at < 0 ? null : files[at + step] ?? null;
}

/** "3 of 12" among the files: {at, of}, or null. */
export function position(entries, path) {
  const files = entries.filter((e) => !e.isDir);
  const at = files.findIndex((e) => e.path === path);
  return at < 0 ? null : { at: at + 1, of: files.length };
}

const KEYS = { ArrowUp: 'up', ArrowDown: 'down', ArrowLeft: 'left', ArrowRight: 'right', Escape: 'close' };
// Where these keys already mean something: typing, a player, menus, the divider.
const TAKEN = 'input,textarea,select,audio,video,.cm-editor,[contenteditable]:not([contenteditable="false"]),[role="menu"],[role="separator"],[role="dialog"]';

/** 'up' | 'down' | 'left' | 'right' | 'close' for a keydown that is ours to use, else null. */
export function keyIntent(event) {
  if (event.defaultPrevented || event.altKey || event.ctrlKey || event.metaKey || event.shiftKey) return null;
  if (event.target?.closest?.(TAKEN)) return null;
  return KEYS[event.key] ?? null;
}

/** Files fetched before they are asked for: small pictures and PDFs, next one first. */
export const AHEAD_LIMIT = 10 * 1024 * 1024;
export function aheadOf(entries, path) {
  return [neighbour(entries, path, 1), neighbour(entries, path, -1)]
    .filter((e) => e && ['image', 'pdf'].includes(previewKind(e)) && e.size <= AHEAD_LIMIT);
}
