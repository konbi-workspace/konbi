// The photo editor's pure parts and its canvas work. All in the browser, no
// library. An edit is {turn, flip, crop, light…}: the picture is turned (`turn`, clockwise
// degrees), then mirrored left–right (`flip`); `crop` is in fractions of that result.

import { keepExif } from './exif.js';

export const FORMATS = { png: 'image/png', jpeg: 'image/jpeg', webp: 'image/webp' };
export const MAX_SIDE = 16384;                          // browsers' canvas limit
const ext = (name) => (/\.([^./]+)$/.exec(String(name || '').toLowerCase()) || [])[1] || '';
/** The output type: png, jpeg and webp stay; others become PNG. */
export function sameFormat(name) {
  const e = ext(name);
  return e === 'jpg' || e === 'jpeg' ? FORMATS.jpeg : e === 'webp' ? FORMATS.webp : FORMATS.png;
}

export const WHOLE = Object.freeze({ x: 0, y: 0, w: 1, h: 1 });
export const UNEDITED = Object.freeze({ turn: 0, flip: false, crop: WHOLE, brightness: 0, contrast: 0, saturation: 0, longest: 0 });
export const SMALLEST_CROP = 0.02;

// What a browser decodes. Not HEIC or RAW; not GIF, which may be animated.
export const canEditPhoto = (name) => ['jpg', 'jpeg', 'png', 'webp', 'bmp', 'avif'].includes(ext(name));

export const isEdited = (e) => e.turn !== 0 || e.flip || e.crop.x > 0 || e.crop.y > 0 || e.crop.w < 1 || e.crop.h < 1
  || !!(e.brightness || e.contrast || e.saturation || e.longest);

const turned = (deg) => ((deg % 360) + 360) % 360;

/** A quarter turn as seen on screen (`by`: 90 or -90); the crop goes with the picture. */
export function rotate(e, by) {
  const { x, y, w, h } = e.crop;
  const crop = by > 0 ? { x: 1 - y - h, y: x, w: h, h: w } : { x: y, y: 1 - x - w, w: h, h: w };
  return { ...e, turn: turned(e.turn + (e.flip ? -by : by)), crop };
}

/** Mirror what is on screen, left–right or top–bottom. */
export function mirror(e, vertical = false) {
  const { x, y, w, h } = e.crop;
  return vertical
    ? { ...e, turn: turned(e.turn + 180), flip: !e.flip, crop: { x, y: 1 - y - h, w, h } }
    : { ...e, flip: !e.flip, crop: { x: 1 - x - w, y, w, h } };
}

const within = (v, lo, hi) => Math.max(lo, Math.min(hi, v));

/** The crop after dragging `handle` ('move', or a corner or side: 'n', 'sw'…) by dx, dy
 * (fractions of the picture) from `start`. */
export function dragCrop(start, handle, dx, dy) {
  let { x, y, w, h } = start;
  if (handle === 'move') return { x: within(x + dx, 0, 1 - w), y: within(y + dy, 0, 1 - h), w, h };
  let right = x + w, bottom = y + h;
  if (handle.includes('w')) x = within(x + dx, 0, right - SMALLEST_CROP);
  if (handle.includes('e')) right = within(right + dx, x + SMALLEST_CROP, 1);
  if (handle.includes('n')) y = within(y + dy, 0, bottom - SMALLEST_CROP);
  if (handle.includes('s')) bottom = within(bottom + dy, y + SMALLEST_CROP, 1);
  return { x, y, w: right - x, h: bottom - y };
}

/** The turned picture's size. */
export const orientedSize = (e, { width, height }) => (e.turn % 180 ? { width: height, height: width } : { width, height });

/** What saving writes: the crop in pixels of the turned picture, and the output's size
 * (`longest` only ever makes it smaller). */
export function outputPlan(e, source) {
  const o = orientedSize(e, source);
  const x = Math.round(e.crop.x * o.width), y = Math.round(e.crop.y * o.height);
  const w = within(Math.round(e.crop.w * o.width), 1, o.width - x), h = within(Math.round(e.crop.h * o.height), 1, o.height - y);
  const f = e.longest > 0 && e.longest < Math.max(w, h) ? e.longest / Math.max(w, h) : 1;
  return { crop: { x, y, w, h }, scale: f, width: Math.max(1, Math.round(w * f)), height: Math.max(1, Math.round(h * f)) };
}

/** Brightness, contrast and saturation (-100…100) on RGBA pixels, in place. Done here, not
 * with the canvas's filters, which some phones' browsers lack. */
export function adjustPixels(data, { brightness = 0, contrast = 0, saturation = 0 }) {
  if (!brightness && !contrast && !saturation) return data;
  const b = 1 + brightness / 100, c = 1 + contrast / 100, s = 1 + saturation / 100;
  const level = new Uint8ClampedArray(256);
  for (let v = 0; v < 256; v++) level[v] = (v * b - 128) * c + 128;
  for (let i = 0; i < data.length; i += 4) {
    const r = level[data[i]], g = level[data[i + 1]], bl = level[data[i + 2]];
    if (s === 1) { data[i] = r; data[i + 1] = g; data[i + 2] = bl; continue; }
    const grey = 0.2126 * r + 0.7152 * g + 0.0722 * bl;
    data[i] = grey + (r - grey) * s; data[i + 1] = grey + (g - grey) * s; data[i + 2] = grey + (bl - grey) * s;
  }
  return data;
}

const STRIP = 512;                                      // rows adjusted at a time, to spare memory

/** Draws `bitmap`, turned and mirrored, into `canvas`: the part `plan.crop` at
 * `plan.width` × `plan.height`, with the light and colour changes. */
export function paint(canvas, bitmap, edit, plan, { white = false } = {}) {
  canvas.width = plan.width; canvas.height = plan.height;
  const ctx = canvas.getContext('2d', { willReadFrequently: true });
  if (white) { ctx.fillStyle = '#fff'; ctx.fillRect(0, 0, plan.width, plan.height); }     // no alpha in JPEG
  ctx.imageSmoothingEnabled = true; ctx.imageSmoothingQuality = 'high';
  const o = orientedSize(edit, bitmap);
  ctx.scale(plan.width / plan.crop.w, plan.height / plan.crop.h);
  ctx.translate(o.width / 2 - plan.crop.x, o.height / 2 - plan.crop.y);
  if (edit.flip) ctx.scale(-1, 1);
  ctx.rotate(edit.turn * Math.PI / 180);
  ctx.drawImage(bitmap, -bitmap.width / 2, -bitmap.height / 2);
  if (!edit.brightness && !edit.contrast && !edit.saturation) return;
  for (let top = 0; top < plan.height; top += STRIP) {
    const part = ctx.getImageData(0, top, plan.width, Math.min(STRIP, plan.height - top));
    adjustPixels(part.data, edit);
    ctx.putImageData(part, 0, top);
  }
}

export async function openPhoto(bytes) {
  let bitmap;
  try { bitmap = await createImageBitmap(new Blob([bytes]), { imageOrientation: 'from-image' }); }
  catch { throw Object.assign(new Error('decode'), { code: 'image_decode' }); }
  if (bitmap.width > MAX_SIDE || bitmap.height > MAX_SIDE) { bitmap.close?.(); throw Object.assign(new Error('too big'), { code: 'image_too_big' }); }
  return bitmap;
}

/** The edited picture as a file, in the original's format (others become PNG). A JPEG
 * keeps the original's camera data. */
export async function renderPhoto(bitmap, edit, name, original) {
  let type = sameFormat(name);
  const canvas = document.createElement('canvas');
  const plan = outputPlan(edit, bitmap);
  const encode = () => new Promise((resolve) => canvas.toBlob(resolve, type, type === FORMATS.png ? undefined : 0.92));
  paint(canvas, bitmap, edit, plan, { white: type === FORMATS.jpeg });
  let blob = await encode();
  // A browser that can't encode WebP hands back PNG: use JPEG then.
  if (blob && type === FORMATS.webp && blob.type !== FORMATS.webp) { type = FORMATS.jpeg; paint(canvas, bitmap, edit, plan, { white: true }); blob = await encode(); }
  if (!blob) throw Object.assign(new Error('encode'), { code: 'image_encode' });
  let bytes = new Uint8Array(await blob.arrayBuffer());
  if (type === FORMATS.jpeg) bytes = keepExif(original, bytes, plan);
  return { bytes, type, width: plan.width, height: plan.height };
}

export function editedName(name, type) {
  const e = type === FORMATS.jpeg ? (/\.(jpe?g)$/i.exec(name)?.[1] ?? 'jpg') : type === FORMATS.webp ? 'webp' : 'png';
  return `${String(name).replace(/\.[^./]+$/, '')} (edited).${e}`;
}
