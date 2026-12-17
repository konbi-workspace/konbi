// "Sign" chosen from the list (F48): the reader that opens the file next starts signing.
// Kept in memory for a minute, so an old request never pops up later.
let wanted = null;

export const askSign = (path) => { wanted = { path, until: Date.now() + 60_000 }; };

export function takeSign(path) {
  if (!wanted || wanted.path !== path || Date.now() > wanted.until) return false;
  wanted = null;
  return true;
}
