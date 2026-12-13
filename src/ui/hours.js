// A day hour by hour, wide and tall: the sky, the temperature on a curve, rain and wind.
import { createElement as h } from 'react';
import { Icon } from '@plugin-host/ui';
import { degrees } from '../lib/weather.js';
import { point } from '../lib/sky.js';

const COLUMN = 62;
const muted = 'var(--color-muted-foreground)';

/** 24 hours: today from the hour it is (`from`, the service's local time), another day from midnight. */
export function points(hours, date, from) {
  const start = from ? hours.findIndex((x) => x.time.slice(0, 13) >= from.slice(0, 13)) : hours.findIndex((x) => x.time.startsWith(date));
  return start < 0 ? [] : hours.slice(start, start + 24).filter((x) => Number.isFinite(x.temperature));
}

/** An arrow that flies with the wind (it comes `from` the other side). */
export const Arrow = ({ from, size = 14 }) => h('svg', { width: size, height: size, viewBox: '0 0 24 24', 'aria-hidden': true, fill: 'none', stroke: 'currentColor', strokeWidth: 2.5, strokeLinecap: 'round', strokeLinejoin: 'round', style: { transform: `rotate(${(from + 180) % 360}deg)` } },
  h('path', { d: 'M12 20V5M6 11l6-6 6 6' }));

export function Hours({ hours, date, from, label, t }) {
  const list = points(hours, date, from);
  if (list.length < 2) return null;
  const temps = list.map((x) => x.temperature);
  const low = Math.min(...temps); const span = Math.max(1, Math.max(...temps) - low);
  const y = (v) => 62 - ((v - low) / span) * 44;                 // in the 80 px of the curve
  const curve = list.map((p, i) => `${i ? 'L' : 'M'}${i + 0.5} ${y(p.temperature)}`).join('');
  return h('div', { role: 'group', 'aria-label': label, style: { overflowX: 'auto', paddingBottom: 4 } },
    h('div', { style: { position: 'relative', minWidth: list.length * COLUMN } },
      h('svg', { viewBox: `0 0 ${list.length} 80`, preserveAspectRatio: 'none', 'aria-hidden': true, style: { position: 'absolute', insetInline: 0, top: 46, width: '100%', height: 80 } },
        h('path', { d: `${curve}L${list.length - 0.5} 80L0.5 80Z`, fill: 'var(--color-primary, #185aea)', opacity: 0.08 }),
        h('path', { d: curve, fill: 'none', stroke: 'var(--color-primary, #185aea)', strokeWidth: 2.5, vectorEffect: 'non-scaling-stroke' })),
      h('div', { style: { display: 'flex' } }, list.map((p) => h('div', { key: p.time, 'data-hour': p.time.slice(11, 16), style: { flex: `1 0 ${COLUMN}px`, display: 'flex', flexDirection: 'column', alignItems: 'center', gap: 3, position: 'relative' } },
        h('div', { style: { fontSize: 12.5, color: muted, height: 18 } }, p.time.slice(11, 16)),
        h('div', { style: { height: 24 } }, p.icon ? h(Icon, { name: p.icon }) : null),
        h('div', { style: { height: 80, width: '100%', position: 'relative' } },
          h('span', { style: { position: 'absolute', top: y(p.temperature) - 22, insetInline: 0, textAlign: 'center', fontSize: 14, fontWeight: 600 } }, degrees(p.temperature))),
        h('div', { style: { fontSize: 12, color: 'var(--color-info, #3b82f6)', height: 16 } }, p.rain > 0 ? `${p.rain}%` : ''),
        Number.isFinite(p.wind) ? h('div', { title: Number.isFinite(p.from) ? t(`compass.${point(p.from)}`) : undefined, style: { display: 'flex', flexDirection: 'column', alignItems: 'center', gap: 1, color: muted } },
          Number.isFinite(p.from) ? h(Arrow, { from: p.from }) : null,
          h('span', { style: { fontSize: 11.5 } }, `${Math.round(p.wind)}`)) : null))),
      h('div', { style: { fontSize: 11, color: muted, marginTop: 4, position: 'sticky', insetInlineStart: 0, width: 'max-content' } }, t('hours.units'))));
}
