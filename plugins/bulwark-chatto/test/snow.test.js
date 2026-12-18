import { describe, expect, it } from 'vitest';
import { snow } from '../src/ui/styles.js';

describe('holiday snow', () => {
  it('shows from 1 December to 6 January only', () => {
    for (const day of [new Date(2026, 11, 1), new Date(2026, 11, 31), new Date(2027, 0, 6)]) expect(snow(day)?.backgroundImage).toContain('data:image/svg+xml');
    for (const day of [new Date(2026, 10, 30), new Date(2027, 0, 7), new Date(2027, 6, 14)]) expect(snow(day)).toBeNull();
  });
});
