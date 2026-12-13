// Mount Fuji, konbi's mascot, under the sky of a day: drawn here, no picture is fetched.
import { createElement as h, useId } from 'react';

const SKIES = {
  clear: ['#3b9cf0', '#c4e6ff'], cloudy: ['#8ba3ba', '#dbe4ec'], fog: ['#aab4bd', '#e4e8ec'], drizzle: ['#7890a8', '#c3d2df'],
  rain: ['#52677f', '#9fb2c4'], snow: ['#8fa6c4', '#e8eff8'], storm: ['#2b3350', '#6a7191'], night: ['#0d1b3e', '#2f4677'],
};
const MOUNTAIN = { clear: '#2d5fa8', cloudy: '#4b6488', fog: '#7b8896', drizzle: '#46607f', rain: '#34495f', snow: '#566f94', storm: '#1f2a44', night: '#1a2c56' };

const el = (tag, props, key) => h(tag, { key, ...props });
const cloud = (x, y, s, fill, key, opacity = 1) => h('g', { key, transform: `translate(${x} ${y}) scale(${s})`, fill, opacity },
  el('ellipse', { cx: 0, cy: 8, rx: 30, ry: 11 }, 'a'), el('circle', { cx: -8, cy: 3, r: 12 }, 'b'), el('circle', { cx: 9, cy: 0, r: 15 }, 'c'));
const drops = (count, length, color) => Array.from({ length: count }, (_, i) => {
  const x = 14 + ((i * 47) % 296); const y = 44 + ((i * 29) % 78);
  return el('line', { x1: x, y1: y, x2: x - length / 3, y2: y + length, stroke: color, strokeWidth: 2, strokeLinecap: 'round', opacity: 0.8 }, `d${i}`);
});
const flakes = Array.from({ length: 34 }, (_, i) => el('circle', { cx: 8 + ((i * 53) % 304), cy: 10 + ((i * 31) % 120), r: 1.6 + (i % 3) * 0.7, fill: '#fff', opacity: 0.95 }, `f${i}`));
const sun = h('g', { key: 'sun' }, el('circle', { cx: 262, cy: 36, r: 30, fill: '#ffe08a', opacity: 0.35 }, 'halo'), el('circle', { cx: 262, cy: 36, r: 19, fill: '#ffcc33' }, 'disc'));
const moon = h('g', { key: 'moon' }, el('path', { d: 'M266 18a20 20 0 1 0 14 34a17 17 0 0 1 -14 -34z', fill: '#f4f1d0' }, 'm'),
  ...[[40, 24], [78, 46], [110, 18], [206, 30], [300, 74], [24, 70]].map(([x, y], i) => el('circle', { cx: x, cy: y, r: 1.4, fill: '#fff' }, `s${i}`)));

function weatherOf(word) {
  if (word === 'clear') return [sun, cloud(56, 30, 0.6, '#fff', 'c1', 0.85)];
  if (word === 'night') return [moon];
  if (word === 'cloudy') return [sun, cloud(246, 34, 1.15, '#fff', 'c1'), cloud(70, 26, 0.9, '#f1f5f9', 'c2'), cloud(160, 16, 0.6, '#fff', 'c3', 0.8)];
  if (word === 'fog') return [cloud(70, 30, 0.9, '#fff', 'c1', 0.7), ...[72, 90, 108].map((y, i) => el('rect', { x: i % 2 ? 4 : 30, y, width: 270, height: 9, rx: 4.5, fill: '#fff', opacity: 0.55 }, `b${i}`))];
  if (word === 'drizzle') return [cloud(90, 28, 1.2, '#e2e8f0', 'c1'), cloud(236, 34, 1, '#cbd5e1', 'c2'), ...drops(18, 7, '#dbeafe')];
  if (word === 'rain') return [cloud(78, 26, 1.4, '#94a3b8', 'c1'), cloud(176, 20, 1.1, '#aab8c9', 'c2'), cloud(256, 34, 1.3, '#8493a8', 'c3'), ...drops(34, 13, '#dbeafe')];
  if (word === 'snow') return [cloud(80, 26, 1.2, '#fff', 'c1'), cloud(240, 30, 1.1, '#f1f5f9', 'c2'), ...flakes];
  return [cloud(86, 26, 1.5, '#4b5472', 'c1'), cloud(224, 28, 1.5, '#3d4562', 'c2'), ...drops(22, 13, '#c7d2fe'),
    el('path', { d: 'M236 38l-15 30h11l-8 28l27-37h-12l9-21z', fill: '#ffd83d' }, 'bolt')];
}

/** `word` as sky() names it, or 'night'. */
export function FujiScene({ word, title, style }) {
  const id = `fuji${useId().replace(/\W/g, '')}`;
  const name = SKIES[word] ? word : 'cloudy';
  const [top, low] = SKIES[name];
  const ground = name === 'snow' ? '#f4f8fd' : name === 'night' ? '#11203f' : name === 'storm' ? '#202a3f' : name === 'rain' || name === 'fog' ? '#5c7a6b' : '#5ea36a';
  return h('svg', { viewBox: '0 0 320 150', preserveAspectRatio: 'xMidYMax slice', role: 'img', 'aria-label': title, 'data-scene': name, style: { display: 'block', width: '100%', ...style } },
    h('defs', null, h('linearGradient', { id, x1: 0, y1: 0, x2: 0, y2: 1 }, el('stop', { offset: '0', stopColor: top }, 'a'), el('stop', { offset: '1', stopColor: low }, 'b'))),
    h('rect', { width: 320, height: 150, fill: `url(#${id})` }),
    // the mountain: Fuji's long slopes and flat summit, its snow with the logo's wavy edge
    h('path', { d: 'M14 150C70 122 112 74 140 46Q146 40 152 43L160 41L168 43Q174 40 180 46C208 74 250 122 306 150Z', fill: MOUNTAIN[name] }),
    h('path', { d: 'M140 46Q146 40 152 43L160 41L168 43Q174 40 180 46C188 54 197 65 206 74Q198 85 192 74Q185 66 178 78Q171 88 164 75Q159 68 153 78Q146 90 139 76Q133 68 127 78Q120 86 114 74C123 64 132 54 140 46Z', fill: name === 'night' ? '#c7d2ee' : '#fff' }),
    h('path', { d: 'M0 150V132Q50 118 100 134T210 134T320 128V150Z', fill: ground }),
    ...weatherOf(name));
}
