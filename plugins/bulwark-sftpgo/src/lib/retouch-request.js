// "Retouch", Crop, Rotate or Flip chosen from the list (F54): the viewer that shows the picture, mounted already or
// opened next, starts the photo editor. Kept for a minute, so an old request never pops up later.
let wanted = null;
const listeners = new Set();

export function askRetouch(path, tool = null) {
  wanted = { path, tool, until: Date.now() + 60_000 };
  listeners.forEach((f) => f());
}

export const onRetouchAsked = (f) => { listeners.add(f); return () => listeners.delete(f); };

/** `{tool}` (null: the whole editor) when asked for this file, once; else null. */
export function takeRetouch(path) {
  if (!wanted || wanted.path !== path || Date.now() > wanted.until) return null;
  const { tool } = wanted;
  wanted = null;
  return { tool };
}
