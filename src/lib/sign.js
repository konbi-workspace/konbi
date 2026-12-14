// Sign a PDF (SPEC F45): a picture of one's signature, drawn or taken from an image, is
// placed by hand on a page of the PDF reader and stamped there with pdf-lib (MIT), in the
// browser; the signed copy is saved beside the original, which stays as it was. This is a
// visible signature, not a certificate (no cryptographic seal).

import { PDFDocument, degrees } from 'pdf-lib';

export const SIGNATURE_KEY = 'signature';             // api.storage: the last one, {png, ratio}
export const MAX_SIGNATURE = 200_000;                  // characters of a kept data URL

const PNG_URL = /^data:image\/png;base64,[A-Za-z0-9+/]+=*$/;

/** A kept or given signature if it can be used: {png, ratio}; otherwise null. */
export function validSignature(s) {
  if (!s || typeof s !== 'object') return null;
  const ratio = Number(s.ratio);
  if (typeof s.png !== 'string' || s.png.length > MAX_SIGNATURE || !PNG_URL.test(s.png)) return null;
  if (!(ratio > 0.05 && ratio < 50)) return null;
  return { png: s.png, ratio };
}

/** "Contract.pdf" -> "Contract (signed).pdf"; `word` is the language's. */
export function signedName(name, word) {
  const m = /^(.*?)(\.pdf)?$/i.exec(String(name));
  return `${m[1] || 'document'} (${word})${m[2] || '.pdf'}`;
}

/**
 * The box around what was drawn: {x, y, w, h} in pixels, with `pad` around it, or null when
 * nothing is. `alpha(x, y)` is a pixel's opacity (0-255).
 */
export function inkBox(width, height, alpha, pad = 0) {
  let x0 = width, y0 = height, x1 = -1, y1 = -1;
  for (let y = 0; y < height; y += 1) {
    for (let x = 0; x < width; x += 1) {
      if (alpha(x, y) > 16) { if (x < x0) x0 = x; if (x > x1) x1 = x; if (y < y0) y0 = y; if (y > y1) y1 = y; }
    }
  }
  if (x1 < 0) return null;
  const x = Math.max(0, x0 - pad), y = Math.max(0, y0 - pad);
  return { x, y, w: Math.min(width, x1 + 1 + pad) - x, h: Math.min(height, y1 + 1 + pad) - y };
}

/**
 * A photo or scan of a signature on paper: light pixels become clear, the rest keeps its
 * colour, in place (RGBA bytes).
 */
export function clearPaper(data) {
  for (let i = 0; i < data.length; i += 4) {
    const light = (data[i] * 299 + data[i + 1] * 587 + data[i + 2] * 114) / 1000;
    if (light > 200) data[i + 3] = 0;
    else if (light > 150) data[i + 3] = Math.round(data[i + 3] * (200 - light) / 50);
  }
  return data;
}

/** The spot the reader gave, checked: {page, x, y, width, height, rotate}; null if unusable. */
export function validSpot(m) {
  if (!m || !m.ok) return null;
  const n = (v) => (typeof v === 'number' && Number.isFinite(v) ? v : NaN);
  const spot = { page: n(m.page), x: n(m.x), y: n(m.y), width: n(m.width), height: n(m.height), rotate: n(m.rotate) };
  if (!Number.isInteger(spot.page) || spot.page < 1) return null;
  if ([spot.x, spot.y, spot.width, spot.height].some(Number.isNaN) || spot.width <= 0 || spot.height <= 0) return null;
  if (![0, 90, 180, 270].includes(spot.rotate)) spot.rotate = 0;
  return spot;
}

const fail = (reason) => Object.assign(new Error(reason), { reason });

/** The PDF with the signature on it (Uint8Array). Rejects with `reason` 'locked' or 'damaged'. */
export async function signPdf(bytes, signature, spot) {
  let doc;
  try { doc = await PDFDocument.load(bytes, { updateMetadata: false }); } catch (err) {
    throw fail(err?.constructor?.name === 'EncryptedPDFError' || /encrypt/i.test(err?.message || '') ? 'locked' : 'damaged');
  }
  if (spot.page > doc.getPageCount()) throw fail('damaged');
  const page = doc.getPage(spot.page - 1);
  const image = await doc.embedPng(signature.png);
  // As seen: the reader turned the page by `rotate`, so the picture turns as much the
  // other way round its lower left corner to stand upright.
  page.drawImage(image, { x: spot.x, y: spot.y, width: spot.width, height: spot.height, rotate: degrees(spot.rotate) });
  return doc.save();
}

/** The text for a failure's reason. */
export const signError = (reason) => `sign.error.${['locked', 'damaged'].includes(reason) ? reason : 'failed'}`;
