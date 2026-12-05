// The figures of the bar under the list (SPEC F32). The bar's own tests are shared.
import { describe, expect, it } from 'vitest';
import { weigh } from '../src/lib/usage.js';

describe('what is listed', () => {
  it('counts folders but weighs files only', () => {
    expect(weigh([{ isDir: true, size: 4096 }, { size: 10 }, { size: 5 }])).toEqual({ count: 3, size: 15 });
  });
});
