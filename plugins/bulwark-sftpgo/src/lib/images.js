// Image tools (SPEC F16), all in the browser: nothing goes to a server. Re-encoding drops
// metadata (EXIF, GPS). Which tools there are and the results' names are here; the work
// itself is shared with Photos (shared/photo-editor/src/tools.js).

// What a browser's canvas writes and holds is the same for the photo editor.
import { FORMATS, MAX_SIDE, canEditPhoto, sameFormat } from '../../shared/photo-editor/src/photo.js';
import { planImage, processImage } from '../../shared/photo-editor/src/tools.js';
import { tooBig } from './preview.js';
export { FORMATS, MAX_SIDE, sameFormat, planImage, processImage };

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
