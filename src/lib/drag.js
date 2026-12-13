// Photos dragged onto a tag of the menu. The drag carries ids under a type of its own, so it
// is never taken for files from the computer (which are uploaded).

export const PHOTOS = 'application/x-konbi-photos';

/** What dragging the photo `id` takes: every selected one if it is among them, else itself. */
export const dragged = (id, selected) => (selected?.has(id) ? [...selected] : [id]);

export const isPhotoDrag = (e) => [...(e.dataTransfer?.types || [])].includes(PHOTOS);

export function droppedIds(e) {
  try { const ids = JSON.parse(e.dataTransfer.getData(PHOTOS)); return Array.isArray(ids) ? ids : []; }
  catch { return []; }
}
