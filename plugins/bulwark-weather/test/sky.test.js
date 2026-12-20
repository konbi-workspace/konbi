import { describe, expect, it } from 'vitest';
import { moon, point, SIGNS, sunSign } from '../src/lib/sky.js';

describe('the moon and the signs', () => {
  it('finds the known new and full moons', () => {
    expect(moon(new Date('2026-12-09T00:52:00Z'))).toMatchObject({ phase: 'new' });
    expect(moon(new Date('2026-12-24T01:28:00Z'))).toMatchObject({ phase: 'full' });
    expect(moon(new Date('2026-12-24T01:28:00Z')).lit).toBeGreaterThan(98);
  });
  it('places the sun in its sign, and names the wind\'s side', () => {
    expect(SIGNS[sunSign(new Date('2026-12-13T12:00:00Z'))]).toBe('sagittarius');
    expect(SIGNS[sunSign(new Date('2026-04-01T12:00:00Z'))]).toBe('aries');
    expect([point(0), point(95), point(350)]).toEqual(['n', 'e', 'n']);
  });
});
