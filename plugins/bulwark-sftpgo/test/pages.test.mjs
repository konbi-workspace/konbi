import { describe, expect, it } from 'vitest';
import { PDFDocument } from 'pdf-lib';
import { extractPages, openPdf, parsePages, writePages } from '../src/lib/pages.js';

describe('parsePages', () => {
  it('reads pages and ranges, in the order written', () => {
    expect(parsePages('2-3, 1', 3)).toEqual([2, 3, 1]);
    expect(parsePages(' 3 – 1 ;', 3)).toEqual([3, 2, 1]);
  });
  it('refuses what is not there or not a number', () => {
    for (const text of ['', '0', '4', '2-9', 'a', '1-', '1,x']) expect(parsePages(text, 3)).toBeNull();
  });
});

describe('extractPages', () => {
  it('makes a PDF of the chosen pages', async () => {
    const doc = await PDFDocument.create();
    for (const w of [10, 20, 30]) doc.addPage([w, 100]);
    const out = await extractPages(await openPdf(await doc.save()), [3, 1]);
    expect((await PDFDocument.load(out)).getPages().map((p) => p.getWidth())).toEqual([30, 10]);
  });
  it('says a file that is not a PDF is damaged', async () => {
    await expect(openPdf(new TextEncoder().encode('hello'))).rejects.toMatchObject({ reason: 'damaged' });
  });
});

describe('writePages', () => {
  it('writes runs as ranges, readable again', () => {
    expect(writePages([1, 2, 3, 5])).toBe('1-3, 5');
    expect(parsePages(writePages([2, 4, 5]), 5)).toEqual([2, 4, 5]);
    expect(writePages([])).toBe('');
  });
});
