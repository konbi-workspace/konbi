// The image tools' work, shared by Drive and Photos: what a tool gives from a picture's size,
// and the decode, canvas and encode in the browser. Re-encoding drops metadata (EXIF, GPS).

import { FORMATS, MAX_SIDE, sameFormat } from './photo.js';

const ext = (name) => (/\.([^./]+)$/.exec(String(name || '').toLowerCase()) || [])[1] || '';
const clampInt = (v, lo, hi) => Math.max(lo, Math.min(hi, Math.round(Number(v) || 0)));

/**
 * What to do, from the source size: { crop: {x,y,w,h}, rotate (deg), flipX, flipY,
 * width, height (output), type (mime), quality (0-1 or undefined) }.
 */
export function planImage(tool, options, { width: W, height: H, name }) {
  const plan = { width: W, height: H, type: sameFormat(name), quality: undefined };
  const o = options || {};
  if (tool === 'resize') {
    let w, h;
    if (o.mode === 'percent') { const f = (+o.percent || 100) / 100; w = W * f; h = H * f; }
    else {
      const mw = +o.width || Infinity, mh = +o.height || Infinity;
      const f = Math.min(mw / W, mh / H);
      w = W * f; h = H * f;
    }
    plan.width = clampInt(w, 1, MAX_SIDE); plan.height = clampInt(h, 1, MAX_SIDE);
  } else if (tool === 'convert') {
    plan.type = FORMATS[o.format] || FORMATS.png;
    plan.quality = plan.type === FORMATS.png ? undefined : clampInt(o.quality || 85, 1, 100) / 100;
  } else if (tool === 'compress') {
    // PNG doesn't compress with a quality: it becomes WebP (or JPEG where WebP can't be encoded).
    plan.type = plan.type === FORMATS.png ? FORMATS.webp : plan.type;
    plan.quality = clampInt(o.quality || 75, 1, 100) / 100;
    const max = +o.max || 0;
    if (max > 0 && Math.max(W, H) > max) { const f = max / Math.max(W, H); plan.width = clampInt(W * f, 1, MAX_SIDE); plan.height = clampInt(H * f, 1, MAX_SIDE); }
  } else if (tool === 'strip') {
    plan.quality = plan.type === FORMATS.png ? undefined : 0.95;
  }
  return plan;
}

/** Decode, transform and encode in the browser. Returns { bytes, type, width, height }. */
export async function processImage(bytes, name, tool, options) {
  const source = new Blob([bytes], { type: `image/${ext(name) === 'jpg' ? 'jpeg' : ext(name)}` });
  let bitmap;
  try { bitmap = await createImageBitmap(source, { imageOrientation: 'from-image' }); }
  catch { throw Object.assign(new Error('decode'), { code: 'image_decode' }); }
  try {
    if (bitmap.width > MAX_SIDE || bitmap.height > MAX_SIDE) throw Object.assign(new Error('too big'), { code: 'image_too_big' });
    const plan = planImage(tool, options, { width: bitmap.width, height: bitmap.height, name });
    const canvas = document.createElement('canvas');
    canvas.width = plan.width; canvas.height = plan.height;
    const ctx = canvas.getContext('2d');
    if (plan.type === FORMATS.jpeg) { ctx.fillStyle = '#fff'; ctx.fillRect(0, 0, plan.width, plan.height); }   // no alpha in JPEG
    ctx.imageSmoothingEnabled = true; ctx.imageSmoothingQuality = 'high';
    ctx.drawImage(bitmap, 0, 0, plan.width, plan.height);
    let blob = await new Promise((resolve) => canvas.toBlob(resolve, plan.type, plan.quality));
    // A browser that can't encode WebP hands back PNG: use JPEG then.
    if (blob && plan.type === FORMATS.webp && blob.type !== FORMATS.webp) {
      plan.type = FORMATS.jpeg;
      ctx.globalCompositeOperation = 'destination-over'; ctx.setTransform(1, 0, 0, 1, 0, 0);
      ctx.fillStyle = '#fff'; ctx.fillRect(0, 0, plan.width, plan.height);
      blob = await new Promise((resolve) => canvas.toBlob(resolve, plan.type, plan.quality));
    }
    if (!blob) throw Object.assign(new Error('encode'), { code: 'image_encode' });
    return { bytes: new Uint8Array(await blob.arrayBuffer()), type: plan.type, width: plan.width, height: plan.height };
  } finally { bitmap.close?.(); }
}
