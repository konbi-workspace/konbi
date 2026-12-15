// The day's grid: the same date and language give the same grid to everyone.
import { THEMES } from './words.js';

export const SIZE = 12;
export const COUNT = 12;
const DIRECTIONS = [[1, 0], [0, 1], [1, 1], [1, -1], [-1, 0], [0, -1], [-1, -1], [-1, 1]];
// Letters as often as in the language, roughly, so the fill doesn't give the words away.
const FILL = 'EEEEEEEEAAAAAIIIIINNNNNRRRRRSSSSSTTTTTOOOOLLLLUUUDDDCCMMPPGBFHVQJXYZK';

export function dayKey(date) {
  const two = (n) => String(n).padStart(2, '0');
  return `${date.getFullYear()}-${two(date.getMonth() + 1)}-${two(date.getDate())}`;
}

/** Numbers 0..1 from a text (mulberry32). */
function random(seed) {
  let a = 2166136261;
  for (const c of seed) a = Math.imul(a ^ c.charCodeAt(0), 16777619);
  return () => {
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const shuffled = (list, next) => {
  const out = [...list];
  for (let i = out.length - 1; i > 0; i -= 1) { const j = Math.floor(next() * (i + 1)); [out[i], out[j]] = [out[j], out[i]]; }
  return out;
};

/** {theme, words: [...], rows: ["ABC…"]} for a day ("2026-12-14") and a language. */
export function puzzle(day, language) {
  const themes = THEMES[language] ?? THEMES.en;
  const number = Math.floor(Date.parse(`${day}T00:00:00Z`) / 86400000);
  const { theme, words } = themes[((number % themes.length) + themes.length) % themes.length];
  const next = random(`${day} ${language}`);
  const grid = Array.from({ length: SIZE }, () => Array(SIZE).fill(''));
  const placed = [];
  // The longest first: they are the hardest to fit.
  for (const word of shuffled(words, next).sort((a, b) => b.length - a.length)) {
    if (placed.length === COUNT) break;
    if (word.length > SIZE || placed.some((p) => p.includes(word) || word.includes(p))) continue;
    for (let tries = 0; tries < 200; tries += 1) {
      const [dx, dy] = DIRECTIONS[Math.floor(next() * DIRECTIONS.length)];
      const x = Math.floor(next() * SIZE), y = Math.floor(next() * SIZE);
      const cells = Array.from(word, (letter, i) => [x + dx * i, y + dy * i, letter]);
      if (!cells.every(([cx, cy, letter]) => grid[cy]?.[cx] !== undefined && (grid[cy][cx] === '' || grid[cy][cx] === letter))) continue;
      for (const [cx, cy, letter] of cells) grid[cy][cx] = letter;
      placed.push(word);
      break;
    }
  }
  const rows = grid.map((row) => row.map((c) => c || FILL[Math.floor(next() * FILL.length)]).join(''));
  return { theme, words: [...placed].sort(), rows };
}

/** The cells from one to another, when they are on a line or a diagonal; else null. */
export function line([x1, y1], [x2, y2]) {
  const dx = x2 - x1, dy = y2 - y1;
  if (dx && dy && Math.abs(dx) !== Math.abs(dy)) return null;
  const n = Math.max(Math.abs(dx), Math.abs(dy));
  return Array.from({ length: n + 1 }, (_, i) => [x1 + Math.sign(dx) * i, y1 + Math.sign(dy) * i]);
}

/** The word of `words` those cells spell, either way round, or null. */
export function wordAt(rows, cells, words) {
  if (!cells) return null;
  const text = cells.map(([x, y]) => rows[y][x]).join('');
  const back = [...text].reverse().join('');
  return words.find((w) => w === text || w === back) ?? null;
}

export const clock = (seconds) => `${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, '0')}`;
