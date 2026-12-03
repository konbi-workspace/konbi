import { describe, expect, it } from 'vitest';
import { videoLength } from '../src/lib/format.js';

describe('videoLength', () => {
  it('reads milliseconds, as Immich 3.4 sends them', () => {
    expect(videoLength(6000)).toBe('0:06');
    expect(videoLength('65400')).toBe('1:05');
    expect(videoLength(3723000)).toBe('1:02:03');
    expect(videoLength(400)).toBe('0:00');
  });
  it('reads clock texts', () => {
    expect(videoLength('0:00:06.00000')).toBe('0:06');
    expect(videoLength('1:02:03.5')).toBe('1:02:03');
  });
  it('is empty when unknown', () => {
    for (const d of [null, undefined, '', 0, '0:00:00.00000', 'x']) expect(videoLength(d)).toBe('');
  });
});
