// Image tools (SPEC F16), all in the browser: decode, transform on a canvas,
// encode. Nothing goes to a server. Re-encoding drops metadata (EXIF, GPS).
// Pure parts (plans, names, sizes) are here; the canvas part is processImage().

const ext = (name) => (/\.([^./]+)$/.exec(String(name || '').toLowerCase()) || [])[1] || '';
const stem = (name) => String(name).replace(/\.[^./]+$/, '');

// Raster formats a browser decodes. SVG, HEIC and TIFF are left out.
export const IMAGE_TOOL_EXT = ['png', 'jpg', 'jpeg', 'webp', 'gif', 'bmp', 'avif'];
export const isToolImage = (entry) => !!entry && !entry.isDir && IMAGE_TOOL_EXT.includes(ext(entry.name));

export const FORMATS = { png: 'image/png', jpeg: 'image/jpeg', webp: 'image/webp' };
const EXT_OF = { 'image/png': 'png', 'image/jpeg': 'jpg', 'image/webp': 'webp' };
/** The output type when keeping the format: png, jpeg and webp stay; others become PNG. */
export function sameFormat(name) {
  const e = ext(name);
  return e === 'jpg' || e === 'jpeg' ? FORMATS.jpeg : e === 'webp' ? FORMATS.webp : FORMATS.png;
}

export const IMAGE_TOOLS = [
  { id: 'resize', suffix: 'resized', inPlace: true, defaults: { mode: 'percent', percent: '50', width: '1920', height: '1080' },
    valid: (o) => o.mode === 'percent' ? +o.percent > 0 && +o.percent <= 400 : +o.width > 0 || +o.height > 0 },
  { id: 'rotate', suffix: 'rotated', inPlace: true, defaults: { turn: '90', flip: 'none' } },
  { id: 'crop', suffix: 'cropped', inPlace: true, defaults: { top: '0', right: '0', bottom: '0', left: '0' },
    valid: (o) => ['top', 'right', 'bottom', 'left'].every((k) => +o[k] >= 0 && +o[k] < 100) && +o.left + +o.right < 100 && +o.top + +o.bottom < 100 },
  { id: 'convert', suffix: '', inPlace: false, defaults: { format: 'webp', quality: '85' } },
  { id: 'compress', suffix: 'compressed', inPlace: true, defaults: { quality: '75', max: '2560' } },
  { id: 'strip', suffix: 'clean', inPlace: true, defaults: {} },
];
export const imageToolById = (id) => IMAGE_TOOLS.find((x) => x.id === id);

const clampInt = (v, lo, hi) => Math.max(lo, Math.min(hi, Math.round(Number(v) || 0)));
export const MAX_SIDE = 16384;   // browsers' canvas limit (and memory): bigger is refused

/**
 * What to do, from the source size: { crop: {x,y,w,h}, rotate (deg), flipX, flipY,
 * width, height (output), type (mime), quality (0-1 or undefined) }.
 */
export function planImage(tool, options, { width: W, height: H, name }) {
  const plan = { crop: { x: 0, y: 0, w: W, h: H }, rotate: 0, flipX: false, flipY: false, width: W, height: H, type: sameFormat(name), quality: undefined };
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
  } else if (tool === 'rotate') {
    plan.rotate = { '90': 90, '180': 180, '270': 270 }[o.turn] || 0;
    plan.flipX = o.flip === 'horizontal'; plan.flipY = o.flip === 'vertical';
    if (plan.rotate % 180) { plan.width = H; plan.height = W; }
  } else if (tool === 'crop') {
    const x = Math.round(W * (+o.left || 0) / 100), y = Math.round(H * (+o.top || 0) / 100);
    const w = Math.max(1, W - x - Math.round(W * (+o.right || 0) / 100));
    const h = Math.max(1, H - y - Math.round(H * (+o.bottom || 0) / 100));
    plan.crop = { x, y, w, h }; plan.width = w; plan.height = h;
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
    ctx.translate(plan.width / 2, plan.height / 2);
    ctx.rotate(plan.rotate * Math.PI / 180);
    ctx.scale(plan.flipX ? -1 : 1, plan.flipY ? -1 : 1);
    const sideways = plan.rotate % 180 !== 0;
    const dw = sideways ? plan.height : plan.width, dh = sideways ? plan.width : plan.height;
    const c = plan.crop;
    ctx.drawImage(bitmap, c.x, c.y, c.w, c.h, -dw / 2, -dh / 2, dw, dh);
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
