import { describe, expect, it } from 'vitest';
import { createElement as h } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { FujiScene } from '../src/ui/fuji.js';
import { points } from '../src/ui/hours.js';
import { sky } from '../src/lib/weather.js';

describe('Fuji under the weather', () => {
  it('has a painting of its own for every sky there is, large and small, and for a clear night', () => {
    const words = [...[0, 3, 45, 53, 63, 75, 95].map((code) => sky(code).word), 'night'];
    const shown = words.flatMap((word) => [false, true].map((small) => renderToStaticMarkup(h(FujiScene, { word, small, title: 'x' })).match(/src="([^"]+)"/)[1]));
    expect(new Set(shown).size).toBe(words.length * 2);
    expect(renderToStaticMarkup(h(FujiScene, { word: 'rain', title: 'Rain' }))).toContain('data-scene="rain"');
  });
  it('takes a day\'s hours, today from now on', () => {
    const hours = Array.from({ length: 48 }, (_, i) => ({ time: `2026-12-${13 + Math.floor(i / 24)}T${String(i % 24).padStart(2, '0')}:00`, temperature: i }));
    expect(points(hours, '2026-12-14').map((p) => p.time.slice(11, 13))).toEqual(['00', '03', '06', '09', '12', '15', '18', '21']);
    expect(points(hours, '2026-12-13', '2026-12-13T15:45')[0].time).toBe('2026-12-13T15:00');
  });
});
