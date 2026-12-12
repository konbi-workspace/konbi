import { describe, expect, it } from 'vitest';
import { dayLabels } from '../src/lib/calendar.js';

describe('weather on the calendar', () => {
  it('gives each day a short label and a full one', () => {
    const [label] = dayLabels({ name: 'Lyon' }, [{ date: '2026-12-12', max: -10.4, min: -12, icon: 'snowflake', word: 'snow' }], () => 'Neige');
    expect(label).toEqual({ date: '2026-12-12', text: '❄️ -10° / -12°', title: 'Lyon: Neige, -10° / -12°' });
    expect(label.text.length).toBeLessThanOrEqual(24);
  });
});
