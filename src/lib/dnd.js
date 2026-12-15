// Moving files and folders by dragging them onto a folder (the menu's tree or a
// folder row in the list). The drag carries the item's path under our own type,
// so drops of files from the computer are never mistaken for a move.

import { normalizePath, parentPath } from './paths.js';

export const DRAG_TYPE = 'application/x-konbi-drive-path';

const baseName = (p) => p.split('/').filter(Boolean).pop() || '';

/**
 * Where `source` lands when dropped on `folder`, or null when the drop makes no
 * sense: onto its own folder, onto itself, or a folder into its own subfolder.
 */
export function moveTarget(source, folder) {
  const src = normalizePath(source); const dst = normalizePath(folder);
  if (src === '/' || parentPath(src) === dst) return null;
  if (dst === src || dst.startsWith(src + '/')) return null;
  return (dst === '/' ? '' : dst) + '/' + baseName(src);
}

/**
 * Was this move refused because `source` is a shared folder at the top of Drive? Without
 * konbi's service (shared.js) those can't be moved.
 */
export const isFixedFolder = (source, err) => err?.code === 'forbidden' && parentPath(normalizePath(source)) === '/';

/** Is our kind of drag (an item, not files from the computer) in progress? */
export const isItemDrag = (e) => [...(e.dataTransfer?.types || [])].includes(DRAG_TYPE);

/** Are files from the computer being dragged in (not one of our items)? */
export const isFileDrag = (e) => !isItemDrag(e) && [...(e.dataTransfer?.types || [])].includes('Files');

/**
 * Handlers that make an element a drop target for `folder`: a dragged item moves there
 * (`onMove`), files from the computer go up into it (`onFiles(folder, event)`, which must take
 * what it needs from the event now).
 */
export function dropProps(folder, onMove, setOver, onFiles = null) {
  return {
    onDragOver: (e) => {
      if (onFiles && isFileDrag(e)) { e.preventDefault(); e.dataTransfer.dropEffect = 'copy'; setOver?.(folder); return; }
      if (!isItemDrag(e)) return; e.preventDefault(); e.dataTransfer.dropEffect = 'move'; setOver?.(folder);
    },
    onDragLeave: (e) => { if (!e.currentTarget.contains(e.relatedTarget)) setOver?.(null); },
    onDrop: (e) => {
      if (onFiles && isFileDrag(e)) { e.preventDefault(); e.stopPropagation(); setOver?.(null); onFiles(folder, e); return; }
      if (!isItemDrag(e)) return;
      e.preventDefault(); e.stopPropagation(); setOver?.(null);
      const src = e.dataTransfer.getData(DRAG_TYPE);
      if (src && moveTarget(src, folder)) onMove(src, folder);
    },
  };
}

/** Handlers that make an element draggable as `path`. */
export function dragProps(path) {
  return {
    draggable: true,
    onDragStart: (e) => { e.dataTransfer.setData(DRAG_TYPE, path); e.dataTransfer.setData('text/plain', baseName(path)); e.dataTransfer.effectAllowed = 'move'; },
  };
}

/** Handlers that make an element take a dragged item: a tag of the menu. */
export function takeProps(take, setOver) {
  return {
    onDragOver: (e) => { if (!isItemDrag(e)) return; e.preventDefault(); e.dataTransfer.dropEffect = 'move'; setOver(true); },
    onDragLeave: (e) => { if (!e.currentTarget.contains(e.relatedTarget)) setOver(false); },
    onDrop: (e) => {
      if (!isItemDrag(e)) return;
      e.preventDefault(); e.stopPropagation(); setOver(false);
      const source = e.dataTransfer.getData(DRAG_TYPE);
      if (source) take(source);
    },
  };
}
