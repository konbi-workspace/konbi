// Mount Fuji as one line, the mountain of the konbi logo, with one sign for the sky of a day.
// Drawn here, no picture is fetched.
import { createElement as h } from 'react';

const FUJI = 'M32.89 26.82L32.22 27.61Q31.54 28.4 30.76 27.49L28.55 24.91Q27.77 24 26.99 24.91L24.78 27.49Q24 28.4 23.22 27.49L21.01 24.91Q20.23 24 19.45 24.91L17.24 27.49Q16.46 28.4 15.68 27.49L13.93 25.44Q12.69 24 11.75 25.65L7.21 33.62Q3 41 11.5 41L36.5 41Q45 41 40.79 33.62L30.24 15.11Q28.75 12.5 25.75 12.5L22.25 12.5Q19.25 12.5 17.76 15.11L14.29 21.2';
const K = 3.3;                                             // the logo's mountain in a 320×150 scene

const path = (d, key) => h('path', { key, d });
const sun = (x, y, r = 13) => [h('circle', { key: 'disc', cx: x, cy: y, r }), path([0, 45, 90, 135, 180, 225, 270, 315].map((a) => {
  const c = Math.cos((a * Math.PI) / 180); const s = Math.sin((a * Math.PI) / 180);
  const at = (d) => `${(x + c * d).toFixed(1)} ${(y + s * d).toFixed(1)}`;
  return `M${at(r + 6)}L${at(r + 12)}`;
}).join(''), 'rays')];
const cloud = (x, y) => h('path', { key: 'cloud', d: `M${x} ${y}h34a11 11 0 0 0 1-22a15 15 0 0 0-29-3a12.5 12.5 0 0 0-6 25z` });
const flake = (x, y) => path(`M${x - 4} ${y}h8M${x - 2} ${y - 3.5}l4 7M${x + 2} ${y - 3.5}l-4 7`, `${x}-${y}`);

const SKIES = {
  clear: () => sun(254, 42),
  cloudy: () => [...sun(270, 32, 10), h('g', { key: 'front', fill: 'var(--color-background, #fff)' }, cloud(232, 66))],
  fog: () => [path('M214 44h62M232 58h66M220 72h50M28 92h44M16 106h62', 'mist')],
  drizzle: () => [cloud(240, 56), path('M246 68v5M260 72v5M274 68v5', 'drops')],
  rain: () => [cloud(240, 56), path('M248 66l-6 14M264 66l-6 14M280 66l-6 14M256 86l-4 10M272 86l-4 10', 'drops')],
  snow: () => [cloud(240, 56), flake(246, 72), flake(266, 80), flake(284, 70), flake(252, 92)],
  storm: () => [cloud(240, 56), path('M264 62l-12 20h13l-9 20', 'bolt')],
  night: () => [path('M254 24a20 20 0 1 0 24 30a17 17 0 0 1-24-30z', 'moon'), path('M216 34v8M212 38h8M292 82v8M288 86h8', 'stars')],
};

/** `word` as sky() names it, or 'night'; `small` for a tile of the week: a thicker line. */
export function FujiScene({ word, title, small, style }) {
  const name = SKIES[word] ? word : 'cloudy';
  const width = small ? 7 : 3.4;
  return h('svg', { viewBox: '0 0 320 150', role: 'img', 'aria-label': title, 'data-scene': name, fill: 'none', stroke: 'var(--color-primary, #185aea)', strokeWidth: width, strokeLinecap: 'round', strokeLinejoin: 'round', style: { display: 'block', width: '100%', ...style } },
    path('M34 132H250', 'ground'),
    h('path', { d: FUJI, transform: `translate(${142 - 24 * K} ${132 - 41 * K}) scale(${K})`, strokeWidth: width / K }),
    ...SKIES[name]());
}
