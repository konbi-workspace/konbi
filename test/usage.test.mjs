// The figures of the bar under the list (SPEC F32).
import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { fill, weigh } from '../src/lib/usage.js';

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

describe('what is listed', () => {
  it('counts folders but weighs files only', () => {
    expect(weigh([{ isDir: true, size: 4096 }, { size: 10 }, { size: 5 }])).toEqual({ count: 3, size: 15 });
  });
});

describe('texts', () => {
  it('are there in every language', () => {
    const { locales } = JSON.parse(readFileSync('manifest.json', 'utf8'));
    const keys = Object.keys(locales.en).filter((k) => k.startsWith('status.'));
    for (const l of Object.values(locales)) for (const k of keys) expect(l[k], k).toBeTruthy();
  });
});
