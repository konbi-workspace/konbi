// Merge PDFs (F47): several ticked PDFs become one, made in the browser with pdf-lib.
// Only the pages are carried over, not form fields or bookmarks.
import { PDFDocument } from 'pdf-lib';

const fail = (reason, name) => Object.assign(new Error(reason), { reason, fileName: name });

export const canMerge = (entries) => entries.length > 1 && entries.every((e) => !e.isDir && /\.pdf$/i.test(e.name));

/** One PDF (Uint8Array) from `files` ([{name, bytes}]), in that order. Rejects with `reason`
 * 'locked' or 'damaged', and `fileName` saying which file. */
export async function mergePdfs(files) {
  const out = await PDFDocument.create();
  for (const { name, bytes } of files) {
    try {
      const doc = await PDFDocument.load(bytes, { updateMetadata: false });
      for (const page of await out.copyPages(doc, doc.getPageIndices())) out.addPage(page);
    } catch (err) {
      throw fail(err?.constructor?.name === 'EncryptedPDFError' || /encrypt/i.test(err?.message || '') ? 'locked' : 'damaged', name);
    }
  }
  return out.save();
}
