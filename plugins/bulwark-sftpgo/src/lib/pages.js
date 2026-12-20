// Extract pages (F49): a new PDF with the pages asked for, made in the browser with pdf-lib.
import { PDFDocument, degrees } from 'pdf-lib';

/** "1-3, 5" as page numbers [1,2,3,5], in the order written; null when it isn't a list of
 * pages between 1 and `count`. "5-3" gives 5, 4, 3. */
export function parsePages(text, count) {
  const out = [];
  for (const part of String(text ?? '').split(/[,;]/).map((p) => p.trim()).filter(Boolean)) {
    const m = /^(\d+)(?:\s*[-–]\s*(\d+))?$/.exec(part);
    if (!m) return null;
    const from = Number(m[1]); const to = Number(m[2] ?? m[1]);
    if (from < 1 || to < 1 || from > count || to > count || out.length + Math.abs(to - from) >= 5000) return null;
    const step = to < from ? -1 : 1;
    for (let p = from; p !== to + step; p += step) out.push(p);
  }
  return out.length ? out : null;
}

const fail = (reason) => Object.assign(new Error(reason), { reason });

/** The loaded document. Rejects with `reason` 'locked' or 'damaged'. */
export async function openPdf(bytes) {
  try {
    const doc = await PDFDocument.load(bytes, { updateMetadata: false });
    doc.getPageCount();
    return doc;
  } catch (err) {
    throw fail(err?.constructor?.name === 'EncryptedPDFError' || /encrypt/i.test(err?.message || '') ? 'locked' : 'damaged');
  }
}

/** A PDF (Uint8Array) of `pages` (numbers from 1) of `doc`. */
export async function extractPages(doc, pages) {
  const out = await PDFDocument.create();
  for (const page of await out.copyPages(doc, pages.map((p) => p - 1))) out.addPage(page);
  return out.save();
}

/** [1,2,3,5] as "1-3, 5": what parsePages reads. */
export function writePages(pages) {
  const runs = [];
  for (const p of pages) {
    const last = runs[runs.length - 1];
    if (last && p === last[1] + 1) last[1] = p; else runs.push([p, p]);
  }
  return runs.map(([a, b]) => (a === b ? String(a) : `${a}-${b}`)).join(', ');
}

/** `turns` (0, 90, 180, 270 per page, first page first) added to the pages of `doc`, which
 * is changed; resolves to the PDF (Uint8Array). Forms and bookmarks stay. */
export async function rotatePages(doc, turns) {
  doc.getPages().forEach((page, i) => {
    if (turns[i]) page.setRotation(degrees((((page.getRotation().angle + turns[i]) % 360) + 360) % 360));
  });
  return doc.save();
}
