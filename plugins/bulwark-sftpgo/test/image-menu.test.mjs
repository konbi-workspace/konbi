import { describe, expect, it } from 'vitest';
import { askRetouch, onRetouchAsked, takeRetouch } from '../src/lib/retouch-request.js';

describe('a Retouch asked from the list', () => {
  it('tells the viewer already there, and is taken once by the file it was asked for', () => {
    let told = 0;
    const off = onRetouchAsked(() => { told += 1; });
    askRetouch('/a.png');
    off();
    expect(told).toBe(1);
    expect(takeRetouch('/b.png')).toBe(null);
    expect(takeRetouch('/a.png')).toEqual({ tool: null });
    expect(takeRetouch('/a.png')).toBe(null);
    askRetouch('/a.png', 'crop');
    expect(takeRetouch('/a.png')).toEqual({ tool: 'crop' });
  });
});
