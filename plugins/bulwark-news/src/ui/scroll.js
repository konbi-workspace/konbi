/** Brings the selected row into the list's view. One that is below goes to the top, so that
 * what follows it is seen; one above goes to the bottom, so that what precedes it is seen.
 * `first`: back to the very top. */
export function reveal(row, first) {
  let box = row?.parentElement;
  while (box && !/(auto|scroll)/.test(box.style.overflowY)) box = box.parentElement;
  if (!box) return;
  if (first) { box.scrollTop = 0; return; }
  const at = row.getBoundingClientRect();
  const view = box.getBoundingClientRect();
  if (at.bottom > view.bottom) box.scrollTop += at.top - view.top;
  else if (at.top < view.top) box.scrollTop -= view.bottom - at.bottom;
}
