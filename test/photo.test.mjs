// The photo editor's pure parts and texts. Run by each plugin that includes the editor.
import { describe, expect, it } from 'vitest';
import { exifSegment, keepExif } from '../src/exif.js';
import { LOCALES, photoText } from '../src/locales.js';
import { UNEDITED, adjustPixels, canEditPhoto, dragCrop, editedName, isEdited, mirror, outputPlan, rotate } from '../src/photo.js';

const near = (crop, want) => { for (const k of ['x', 'y', 'w', 'h']) expect(crop[k], k).toBeCloseTo(want[k]); };
const cut = { ...UNEDITED, crop: { x: 0.1, y: 0.2, w: 0.3, h: 0.4 } };

describe('turning and mirroring', () => {
  it('takes the crop along', () => {
    near(rotate(cut, 90).crop, { x: 0.4, y: 0.1, w: 0.4, h: 0.3 });
    near(mirror(cut).crop, { x: 0.6, y: 0.2, w: 0.3, h: 0.4 });
    near(mirror(cut, true).crop, { x: 0.1, y: 0.4, w: 0.3, h: 0.4 });
  });
  it('comes back where it started', () => {
    for (const e of [rotate(rotate(cut, 90), -90), mirror(mirror(cut)), mirror(mirror(cut, true), true)]) {
      near(e.crop, cut.crop); expect([e.turn, e.flip]).toEqual([0, false]);
    }
  });
  it('turns the way seen on screen when mirrored', () => {
    expect(rotate(mirror(UNEDITED), 90)).toMatchObject({ turn: 270, flip: true });
  });
});

describe('cropping', () => {
  it('keeps the box inside the picture, and never empty', () => {
    near(dragCrop(cut.crop, 'move', 5, -5), { x: 0.7, y: 0, w: 0.3, h: 0.4 });
    near(dragCrop(cut.crop, 'nw', -1, -1), { x: 0, y: 0, w: 0.4, h: 0.6 });
    near(dragCrop(cut.crop, 'e', -1, 0), { x: 0.1, y: 0.2, w: 0.02, h: 0.4 });
  });
  it('plans the file in pixels, turned and only ever smaller', () => {
    expect(outputPlan({ ...rotate(cut, 90), longest: 800 }, { width: 4000, height: 3000 })).toMatchObject({ crop: { x: 1200, y: 400, w: 1200, h: 1200 }, width: 800, height: 800 });
    expect(outputPlan({ ...UNEDITED, longest: 9000 }, { width: 40, height: 30 })).toMatchObject({ width: 40, height: 30 });
  });
});

describe('light and colour', () => {
  const px = (change) => [...adjustPixels(new Uint8ClampedArray([200, 100, 50, 128]), change)];
  it('changes nothing at zero, and keeps transparency', () => {
    expect(px({})).toEqual([200, 100, 50, 128]);
    expect(px({ brightness: 50 })).toEqual([255, 150, 75, 128]);
    expect(px({ contrast: -100 })).toEqual([128, 128, 128, 128]);
  });
  it('goes grey without saturation', () => {
    const [r, g, b] = px({ saturation: -100 });
    expect(r).toBe(g); expect(g).toBe(b);
  });
});

describe('what can be edited', () => {
  it('knows its files and names the copy', () => {
    expect(['a.JPG', 'a.png', 'a.webp', 'a.gif', 'a.svg'].map(canEditPhoto)).toEqual([true, true, true, false, false]);
    expect(editedName('trip.JPG', 'image/jpeg')).toBe('trip (edited).JPG');
    expect(editedName('scan.bmp', 'image/png')).toBe('scan (edited).png');
    expect(isEdited(UNEDITED)).toBe(false);
    expect(isEdited(rotate(UNEDITED, 90))).toBe(true);
  });
});

describe('camera data', () => {
  // A little-endian EXIF: orientation 6, a pointer to the camera's directory with the
  // width, and a thumbnail's directory.
  const tiff = new DataView(new ArrayBuffer(8 + 30 + 18));
  tiff.setUint16(0, 0x4949); tiff.setUint16(2, 42, true); tiff.setUint32(4, 8, true);
  tiff.setUint16(8, 2, true);
  const entry = (at, tag, type, value) => { tiff.setUint16(at, tag, true); tiff.setUint16(at + 2, type, true); tiff.setUint32(at + 4, 1, true); tiff.setUint32(at + 8, value, true); };
  entry(10, 0x0112, 3, 6); entry(22, 0x8769, 4, 38); tiff.setUint32(34, 999, true);
  tiff.setUint16(38, 1, true); entry(40, 0xa002, 4, 4000);
  const body = [...'Exif\0\0'].map((c) => c.charCodeAt(0)).concat([...new Uint8Array(tiff.buffer)]);
  const original = new Uint8Array([0xff, 0xd8, 0xff, 0xe1, 0, body.length + 2, ...body, 0xff, 0xda, 0, 2]);
  const fresh = new Uint8Array([0xff, 0xd8, 0xff, 0xda, 0, 2]);

  it('goes to the copy: upright, the new size, no old thumbnail', () => {
    const out = keepExif(original, fresh, { width: 800, height: 600 });
    const seg = exifSegment(out);
    const v = new DataView(seg.buffer, 10);
    expect(v.getUint16(18, true)).toBe(1);
    expect(v.getUint32(34, true)).toBe(0);
    expect(v.getUint32(48, true)).toBe(800);
    expect([...out.slice(-4)]).toEqual([0xff, 0xda, 0, 2]);
    expect(exifSegment(original)[28]).toBe(6);
  });
  it('is left out when there is none, or it is broken', () => {
    expect(keepExif(fresh, fresh, { width: 1, height: 1 })).toBe(fresh);
    const broken = original.slice(); broken[16] = 0xff; broken[17] = 0xff;
    expect(keepExif(broken, fresh, { width: 1, height: 1 })).toBe(fresh);
  });
});

describe('texts', () => {
  it('has the same keys in every language', () => {
    for (const strings of Object.values(LOCALES)) expect(Object.keys(strings)).toEqual(Object.keys(LOCALES.en));
  });
  it('registers them once per host', () => {
    const added = [];
    const api = { i18n: { t: (k) => k, addTranslations: (l) => added.push(l) } };
    photoText(api); photoText(api);
    expect(added).toEqual(Object.keys(LOCALES));
  });
});
