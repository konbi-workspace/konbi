// The status bar's figures and texts. Run by each plugin that includes it.
import { describe, expect, it } from 'vitest';
import { formatSize } from '../src/size.js';
import { STATUS_LOCALES } from '../src/status-texts.js';
import { fill } from '../src/usage.js';

describe('how full', () => {
  it('says what is used and left, and when to warn', () => {
    expect(fill({ used: 25, quota: 100 })).toEqual({ percent: 25, free: 75, level: 'ok' });
    expect(fill({ used: 90, quota: 100 }).level).toBe('almost');
    expect(fill({ used: 130, quota: 100 })).toEqual({ percent: 100, free: 0, level: 'full' });
  });
  it('has nothing to fill without a limit', () => {
    expect(fill({ used: 5, quota: 0 })).toBe(null);
    expect(fill(null)).toBe(null);
  });
});

describe('sizes and texts', () => {
  it('writes sizes in the user\'s language', () => {
    expect([formatSize(2048, 'en'), formatSize(1536, 'fr')]).toEqual(['2 KB', '1,5 Ko']);
  });
  it('has the same keys in every language', () => {
    for (const strings of Object.values(STATUS_LOCALES)) expect(Object.keys(strings)).toEqual(Object.keys(STATUS_LOCALES.en));
  });
});
