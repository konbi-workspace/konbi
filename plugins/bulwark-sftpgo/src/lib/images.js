// Image tools (SPEC F16), all in the browser: decode, transform on a canvas,
// encode. Nothing goes to a server. Re-encoding drops metadata (EXIF, GPS).
// Pure parts (plans, names, sizes) are here; the canvas part is processImage().

// What a browser's canvas writes and holds is the same for the photo editor.
import { FORMATS, MAX_SIDE, canEditPhoto, sameFormat } from '../../shared/photo-editor/src/photo.js';
import { tooBig } from './preview.js';
export { FORMATS, MAX_SIDE, sameFormat };

const ext = (name) => (/\.([^./]+)$/.exec(String(name || '').toLowerCase()) || [])[1] || '';
const stem = (name) => String(name).replace(/\.[^./]+$/, '');

// Raster formats a browser decodes. SVG, HEIC and TIFF are left out.
export const IMAGE_TOOL_EXT = ['png', 'jpg', 'jpeg', 'webp', 'gif', 'bmp', 'avif'];
export const isToolImage = (entry) => !!entry && !entry.isDir && IMAGE_TOOL_EXT.includes(ext(entry.name));

const EXT_OF = { 'image/png': 'png', 'image/jpeg': 'jpg', 'image/webp': 'webp' };

export const IMAGE_TOOLS = [
  { id: 'resize', suffix: 'resized', inPlace: true, defaults: { mode: 'percent', percent: '50', width: '1920', height: '1080' },
    valid: (o) => o.mode === 'percent' ? +o.percent > 0 && +o.percent <= 400 : +o.width > 0 || +o.height > 0 },
  { id: 'convert', suffix: '', inPlace: false, defaults: { format: 'webp', quality: '85' } },
  { id: 'compress', suffix: 'compressed', inPlace: true, defaults: { quality: '75', max: '2560' } },
  { id: 'strip', suffix: 'clean', inPlace: true, defaults: {} },
];
// Crop, turn and mirror are done in the photo editor, seeing the result (konbi/infra#88). It also
// takes a GIF for those (the copy is a still PNG), and only a picture small enough to be shown.
export const canTurnInEditor = (entry) => (canEditPhoto(entry.name) || ext(entry.name) === 'gif') && !tooBig('image', entry.size);
export const imageToolById = (id) => IMAGE_TOOLS.find((x) => x.id === id);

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

/** The result's file name: "photo (resized).jpg", or the new extension for a convert. */
export function imageResultName(name, tool, type) {
  const e = EXT_OF[type] || 'png';
  const t = imageToolById(tool);
  return t?.suffix ? `${stem(name)} (${t.suffix}).${e}` : `${stem(name)}.${e}`;
}

/** Whether the result can replace the original (same tool allows it and same file type). */
export function canReplace(name, tool, type) {
  return !!imageToolById(tool)?.inPlace && EXT_OF[type] === (ext(name) === 'jpeg' ? 'jpg' : ext(name));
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
