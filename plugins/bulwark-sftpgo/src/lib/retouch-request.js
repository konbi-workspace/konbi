// "Retouch" chosen from the list (F54): the viewer that shows the picture, mounted already or
// opened next, starts the photo editor. Kept for a minute, so an old request never pops up later.
let wanted = null;
const listeners = new Set();

export function askRetouch(path) {
  wanted = { path, until: Date.now() + 60_000 };
  listeners.forEach((f) => f());
}

export const onRetouchAsked = (f) => { listeners.add(f); return () => listeners.delete(f); };

export function takeRetouch(path) {
  if (!wanted || wanted.path !== path || Date.now() > wanted.until) return false;
  wanted = null;
  return true;
}
