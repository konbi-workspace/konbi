// The addresses of pictures already shown or fetched ahead (SPEC F37). Going from one picture to the
// next makes no new address and no new decoding when the next one was warmed: the browser keeps what
// it decoded for an address. A few are kept, the oldest revoked, so memory stays small.

import { imageType } from './preview.js';

const MOST = 8;
const kept = new Map();                                 // key → address; oldest first

export const imageKey = (file) => `${file.path}\n${file.modified ?? ''}\n${file.size ?? 0}`;

/** The address for this picture if there is one (and it becomes the newest), else null. */
export function peekImageUrl(key) {
  const url = kept.get(key);
  if (!url) return null;
  kept.delete(key); kept.set(key, url);
  return url;
}

/** The address of a picture's bytes, made once. */
export function imageUrl(key, bytes, type) {
  const had = peekImageUrl(key);
  if (had) return had;
  const url = URL.createObjectURL(new Blob([bytes], { type }));
  kept.set(key, url);
  while (kept.size > MOST) { const [oldest, address] = kept.entries().next().value; kept.delete(oldest); URL.revokeObjectURL(address); }
  return url;
}

/** Makes the address and has the browser decode the picture, so that showing it later is instant. */
export function warmImage(file, bytes) {
  const url = imageUrl(imageKey(file), bytes, imageType(file.name));
  try {
    const img = new Image();
    img.decoding = 'async';
    img.src = url;
    img.decode?.().catch(() => {});                     // a picture that doesn't decode is shown as such later
  } catch { /* no Image: it is only a head start */ }
  return url;
}

export function forgetImageUrls() { for (const url of kept.values()) URL.revokeObjectURL(url); kept.clear(); }
