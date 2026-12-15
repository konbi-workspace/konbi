// Where a small box beside a button goes. No React.
const GAP = 4;
export const EDGE = 8;

/** Below the button when it fits there, else above; never outside the window. */
export function placeBeside(anchor, box, view) {
  const below = anchor.bottom + GAP + box.height <= view.height - EDGE;
  const top = below ? anchor.bottom + GAP : Math.max(EDGE, anchor.top - GAP - box.height);
  const left = Math.min(Math.max(EDGE, anchor.right - box.width), Math.max(EDGE, view.width - EDGE - box.width));
  return { top, left };
}
