import { describe, expect, it } from 'vitest';
import { createElement as h } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { FujiScene } from '../src/ui/fuji.js';
import { points } from '../src/ui/hours.js';
import { sky } from '../src/lib/weather.js';

describe('Fuji under the weather', () => {
  it('has a scene of its own for every sky there is, and for a clear night', () => {
    const words = [...[0, 3, 45, 53, 63, 75, 95].map((code) => sky(code).word), 'night'];
    const drawn = words.map((word) => renderToStaticMarkup(h(FujiScene, { word, title: word })).replace(/aria-label="\w+" /, ''));
    expect(new Set(drawn).size).toBe(words.length);
    expect(renderToStaticMarkup(h(FujiScene, { word: 'rain', title: 'Rain' }))).toContain('data-scene="rain"');
  });
  it('takes 24 hours, today from now on', () => {
    const hours = Array.from({ length: 72 }, (_, i) => ({ time: `2026-12-${13 + Math.floor(i / 24)}T${String(i % 24).padStart(2, '0')}:00`, temperature: i }));
    expect(points(hours, '2026-12-14').map((p) => p.time.slice(8, 13))).toEqual(Array.from({ length: 24 }, (_, i) => `14T${String(i).padStart(2, '0')}`));
    expect(points(hours, '2026-12-13', '2026-12-13T15:45')[0].time).toBe('2026-12-13T15:00');
  });
});
