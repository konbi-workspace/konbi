// A day's temperature hour by hour, a curve, with the chance of rain under it.
import { createElement as h } from 'react';
import { degrees } from '../lib/weather.js';

/** Every third hour of `date`; today from the hour it is (`from`, the service's local time). */
export function points(hours, date, from) {
  const all = hours.filter((x) => x.time.startsWith(date));
  const start = from ? Math.max(0, Math.min(all.findIndex((x) => x.time.slice(0, 13) >= from.slice(0, 13)), all.length - 8)) : 0;
  return all.slice(start).filter((x, i) => i % (from ? 2 : 3) === 0 && Number.isFinite(x.temperature)).slice(0, 8);
}

export function Hours({ hours, date, from, label }) {
  const list = points(hours, date, from);
  if (list.length < 2) return null;
  const low = Math.min(...list.map((x) => x.temperature)); const span = Math.max(1, Math.max(...list.map((x) => x.temperature)) - low);
  const x = (i) => 30 + (i * 540) / (list.length - 1);
  const y = (v) => 70 - ((v - low) / span) * 42;
  const line = list.map((p, i) => `${i ? 'L' : 'M'}${x(i)} ${y(p.temperature)}`).join('');
  const text = (key, tx, ty, value, extra) => h('text', { key, x: tx, y: ty, textAnchor: 'middle', fontSize: 13, fill: 'currentColor', ...extra }, value);
  return h('svg', { viewBox: '0 0 600 120', role: 'img', 'aria-label': `${label}: ${list.map((p) => `${p.time.slice(11, 16)} ${degrees(p.temperature)}`).join(', ')}`, style: { display: 'block', width: '100%', maxHeight: 160 } },     // a wide page doesn't make it tall
    h('path', { d: `${line}L${x(list.length - 1)} 82L${x(0)} 82Z`, fill: 'var(--color-warning, #f59e0b)', opacity: 0.14 }),
    h('path', { d: line, fill: 'none', stroke: 'var(--color-warning, #f59e0b)', strokeWidth: 2.5, strokeLinejoin: 'round' }),
    list.flatMap((p, i) => [
      text(`t${i}`, x(i), y(p.temperature) - 8, degrees(p.temperature)),
      text(`h${i}`, x(i), 98, p.time.slice(11, 16), { opacity: 0.65, fontSize: 12 }),
      Number.isFinite(p.rain) && p.rain > 0 ? text(`r${i}`, x(i), 114, `${p.rain}%`, { fill: 'var(--color-info, #3b82f6)', fontSize: 11 }) : null,
    ]));
}
