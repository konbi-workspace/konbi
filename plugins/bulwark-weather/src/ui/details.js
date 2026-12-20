// Under the hours: the wind, the sun, the moon, and the signs they stand in.
import { createElement as h } from 'react';
import { moon, point, sunSign, SIGNS, SYMBOLS } from '../lib/sky.js';
import { Arrow } from './hours.js';

const muted = { fontSize: 12.5, color: 'var(--color-muted-foreground)' };
const big = { fontSize: 24, fontWeight: 700, lineHeight: 1.2 };
const round = (v) => (Number.isFinite(v) ? Math.round(v) : '–');

/** The moon's lit part, one line like the rest: lit on the right while it grows (northern sky). */
export function MoonFace({ angle, size = 44 }) {
  const waxing = angle < 180;
  const k = Math.cos((angle * Math.PI) / 180);                 // 1 new … -1 full
  const rx = Math.abs(k) * 20;
  const lit = `M24 4A20 20 0 0 ${waxing ? 1 : 0} 24 44A${rx} 20 0 0 ${(k > 0) === waxing ? 0 : 1} 24 4Z`;
  return h('svg', { width: size, height: size, viewBox: '0 0 48 48', 'aria-hidden': true },
    h('circle', { cx: 24, cy: 24, r: 20, fill: 'none', stroke: 'var(--color-primary, #185aea)', strokeWidth: 2 }),
    h('path', { d: lit, fill: 'var(--color-primary, #185aea)' }));
}

const card = (title, ...children) => h('section', { key: title, style: { border: '1px solid var(--color-border)', borderRadius: 16, padding: '10px 14px', display: 'flex', flexDirection: 'column', gap: 4 } },
  h('h2', { style: { margin: 0, fontSize: 13, fontWeight: 600 } }, title), ...children);

export function Details({ day, now, t, clockOf }) {
  const noon = new Date(`${day.date}T12:00:00`);
  const m = moon(noon);
  const s = sunSign(noon);
  const speed = now ? now.wind : day.wind;
  const from = now?.from ?? day.from;
  return h('div', { 'data-testid': 'weather-details', style: { display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(190px, 1fr))', gap: 10 } },
    card(t('wind.title'),
      h('div', { style: { display: 'flex', alignItems: 'center', gap: 10 } }, Number.isFinite(from) ? h(Arrow, { from, size: 30 }) : null, h('span', { style: big }, `${round(speed)} km/h`)),
      Number.isFinite(from) ? h('div', { style: muted }, t('wind.from', { point: t(`compass.${point(from)}`) })) : null,
      Number.isFinite(day.gusts) ? h('div', { style: muted }, t('wind.gusts', { value: round(day.gusts) })) : null),
    card(t('sun.title'),
      h('div', { style: big }, `${clockOf(day.sunrise)} – ${clockOf(day.sunset)}`),
      h('div', { style: muted }, t('sun.riseSet')),
      Number.isFinite(day.uv) ? h('div', { style: muted }, t('sun.uv', { value: round(day.uv) })) : null),
    card(t('moon.title'),
      h('div', { style: { display: 'flex', alignItems: 'center', gap: 12 } }, h(MoonFace, { angle: m.angle }),
        h('div', null, h('div', { style: { fontWeight: 600 } }, t(`moon.${m.phase}`)), h('div', { style: muted }, t('moon.lit', { value: m.lit }))))),
    card(t('astro.title'),
      h('div', null, h('span', { style: big }, `${SYMBOLS[s]}︎ `), t('astro.sunIn', { sign: t(`sign.${SIGNS[s]}`) })),
      h('div', null, h('span', { style: big }, `${SYMBOLS[m.sign]}︎ `), t('astro.moonIn', { sign: t(`sign.${SIGNS[m.sign]}`) }))));
}
