import { describe, expect, it } from 'vitest';
import { bellGlyph, dayLabels } from '../src/lib/calendar.js';

describe('weather on the calendar', () => {
  it('shows today\'s sky and the temperature now in the bell\'s place', () => {
    const glyph = bellGlyph({ name: 'Lyon' }, { now: { temperature: 7.4 }, days: [{ icon: 'cloud-rain', word: 'rain' }] }, () => 'Pluie');
    expect(glyph).toEqual({ icon: 'cloud-rain', text: '7°', title: 'Lyon: Pluie, 7°', page: 'weather' });
  });
  it('gives each day a short label and a full one', () => {
    const [label] = dayLabels({ name: 'Lyon' }, [{ date: '2026-12-12', max: -10.4, min: -12, icon: 'snowflake', word: 'snow' }], () => 'Neige');
    expect(label).toEqual({ date: '2026-12-12', text: '❄️ -10° / -12°', title: 'Lyon: Neige, -10° / -12°' });
    expect(label.text.length).toBeLessThanOrEqual(24);
  });
});
