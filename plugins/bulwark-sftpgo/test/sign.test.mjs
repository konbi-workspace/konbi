import { describe, expect, it } from 'vitest';
import { PDFDocument, PDFName } from 'pdf-lib';
import { clearPaper, inkBox, signError, signPdf, signedName, validSignature, validSpot } from '../src/lib/sign.js';

// A 2 x 1 PNG (one red, one clear pixel).
const PNG = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAIAAAABCAYAAAD0In+KAAAAD0lEQVR4nGP4z8AARAwMAAz8Af9c/RSVAAAAAElFTkSuQmCC';

describe('signedName', () => {
  it('puts the word before .pdf', () => {
    expect(signedName('Contrat.pdf', 'signé')).toBe('Contrat (signé).pdf');
    expect(signedName('a.b.PDF', 'signed')).toBe('a.b (signed).PDF');
    expect(signedName('noext', 'signed')).toBe('noext (signed).pdf');
  });
});

describe('validSignature', () => {
  it('takes a PNG data URL and a sane ratio', () => {
    expect(validSignature({ png: PNG, ratio: 3 })).toEqual({ png: PNG, ratio: 3 });
  });
  it('refuses anything else', () => {
    expect(validSignature(null)).toBeNull();
    expect(validSignature({ png: 'data:image/jpeg;base64,AAAA', ratio: 2 })).toBeNull();
    expect(validSignature({ png: 'javascript:alert(1)', ratio: 2 })).toBeNull();
    expect(validSignature({ png: PNG, ratio: 0 })).toBeNull();
    expect(validSignature({ png: PNG, ratio: 'x' })).toBeNull();
    expect(validSignature({ png: `data:image/png;base64,${'A'.repeat(300000)}`, ratio: 2 })).toBeNull();
  });
});

describe('inkBox', () => {
  it('finds the drawn part, with a margin kept inside the picture', () => {
    const ink = new Set(['3,2', '6,4']);
    expect(inkBox(10, 8, (x, y) => (ink.has(`${x},${y}`) ? 255 : 0))).toEqual({ x: 3, y: 2, w: 4, h: 3 });
    expect(inkBox(10, 8, (x, y) => (ink.has(`${x},${y}`) ? 255 : 0), 5)).toEqual({ x: 0, y: 0, w: 10, h: 8 });
  });
  it('is null on an empty picture', () => {
    expect(inkBox(4, 4, () => 0)).toBeNull();
    expect(inkBox(4, 4, () => 10)).toBeNull();               // faint noise isn't ink
  });
});

describe('clearPaper', () => {
  it('clears white, keeps dark ink, fades what is between', () => {
    const d = new Uint8ClampedArray([255, 255, 255, 255, 20, 20, 60, 255, 175, 175, 175, 255]);
    clearPaper(d);
    expect(d[3]).toBe(0);
    expect(d[7]).toBe(255);
    expect(d[11]).toBeGreaterThan(0);
    expect(d[11]).toBeLessThan(255);
  });
});

describe('validSpot', () => {
  const good = { ok: true, page: 2, x: 10, y: 20, width: 100, height: 40, rotate: 90 };
  it('keeps a usable spot', () => expect(validSpot(good)).toEqual({ page: 2, x: 10, y: 20, width: 100, height: 40, rotate: 90 }));
  it('refuses a failed or broken one', () => {
    expect(validSpot({ ...good, ok: false })).toBeNull();
    expect(validSpot({ ...good, page: 0 })).toBeNull();
    expect(validSpot({ ...good, width: -1 })).toBeNull();
    expect(validSpot({ ...good, x: '10' })).toBeNull();
    expect(validSpot(null)).toBeNull();
  });
  it('treats an odd turn as none', () => expect(validSpot({ ...good, rotate: 45 }).rotate).toBe(0));
});

describe('signPdf', () => {
  const makePdf = async (pages = 2) => {
    const doc = await PDFDocument.create();
    for (let i = 0; i < pages; i += 1) doc.addPage([595, 842]);
    return doc.save();
  };
  const images = (page) => {
    const xobjects = page.node.Resources()?.lookup(PDFName.of('XObject'));
    return xobjects ? xobjects.keys().length : 0;
  };

  it('stamps the picture on the page asked, and only there', async () => {
    const out = await signPdf(await makePdf(), { png: PNG, ratio: 2 }, { page: 2, x: 300, y: 80, width: 160, height: 80, rotate: 0 });
    const doc = await PDFDocument.load(out);
    expect(doc.getPageCount()).toBe(2);
    expect(images(doc.getPage(0))).toBe(0);
    expect(images(doc.getPage(1))).toBe(1);
  });
  it('says when the file is not a PDF', async () => {
    await expect(signPdf(new TextEncoder().encode('hello'), { png: PNG, ratio: 2 }, { page: 1, x: 0, y: 0, width: 1, height: 1, rotate: 0 }))
      .rejects.toMatchObject({ reason: 'damaged' });
  });
  it('refuses a page the file does not have', async () => {
    await expect(signPdf(await makePdf(1), { png: PNG, ratio: 2 }, { page: 3, x: 0, y: 0, width: 1, height: 1, rotate: 0 }))
      .rejects.toMatchObject({ reason: 'damaged' });
  });
  it('names the reasons', () => {
    expect(signError('locked')).toBe('sign.error.locked');
    expect(signError('whatever')).toBe('sign.error.failed');
  });
});
