import { describe, expect, it } from 'vitest';
import { MAX_ZOOM, NO_ZOOM, clamp, zoomAt } from '../src/ui/zoom.js';

const size = { w: 400, h: 300 };

describe('zoom', () => {
  it('keeps the point under the finger', () => {
    expect(zoomAt(NO_ZOOM, 2, 50, 20, size)).toEqual({ scale: 2, x: -50, y: -20 });
  });
  it('stays between the whole picture and the limit', () => {
    expect(zoomAt({ scale: 2, x: 30, y: 0 }, 0.5, 0, 0, size)).toEqual(NO_ZOOM);
    expect(zoomAt(NO_ZOOM, 40, 0, 0, size).scale).toBe(MAX_ZOOM);
  });
  it('cannot be dragged past its edges', () => {
    expect(clamp({ scale: 2, x: 999, y: -999 }, size)).toEqual({ scale: 2, x: 200, y: -150 });
  });
});
