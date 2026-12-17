import { describe, expect, it } from 'vitest';
import { PDFDocument } from 'pdf-lib';
import { canMerge, mergePdfs } from '../src/lib/merge.js';

const pdf = async (...widths) => {
  const doc = await PDFDocument.create();
  for (const w of widths) doc.addPage([w, 100]);
  return doc.save();
};

describe('canMerge', () => {
  const file = (name, isDir = false) => ({ name, isDir });
  it('wants two or more files, all PDFs', () => {
    expect(canMerge([file('a.pdf'), file('b.PDF')])).toBe(true);
    expect(canMerge([file('a.pdf')])).toBe(false);
    expect(canMerge([file('a.pdf'), file('b.txt')])).toBe(false);
    expect(canMerge([file('a.pdf'), file('b.pdf', true)])).toBe(false);
  });
});

describe('mergePdfs', () => {
  it('keeps every page, in the order given', async () => {
    const out = await mergePdfs([{ name: 'a.pdf', bytes: await pdf(10, 20) }, { name: 'b.pdf', bytes: await pdf(30) }]);
    expect((await PDFDocument.load(out)).getPages().map((p) => p.getWidth())).toEqual([10, 20, 30]);
  });
  it('says which file cannot be read', async () => {
    const files = [{ name: 'a.pdf', bytes: await pdf(10) }, { name: 'bad.pdf', bytes: new TextEncoder().encode('hello') }];
    await expect(mergePdfs(files)).rejects.toMatchObject({ reason: 'damaged', fileName: 'bad.pdf' });
  });
});
