// The day's sudoku: made in the browser from the date alone, so everyone gets the same one, with
// exactly one solution. Easy on Monday, hard on Sunday.

function random(seed) {
  let a = 2166136261;
  for (const c of seed) a = Math.imul(a ^ c.charCodeAt(0), 16777619);
  return () => {
    a = (a + 0x6d2b79f5) | 0;
    let x = Math.imul(a ^ (a >>> 15), 1 | a);
    x = (x + Math.imul(x ^ (x >>> 7), 61 | x)) ^ x;
    return ((x ^ (x >>> 14)) >>> 0) / 4294967296;
  };
}
function shuffled(list, rnd) {
  const out = [...list];
  for (let i = out.length - 1; i > 0; i--) { const j = Math.floor(rnd() * (i + 1)); [out[i], out[j]] = [out[j], out[i]]; }
  return out;
}

const box = (i) => Math.floor(i / 27) * 3 + Math.floor((i % 9) / 3);
export const related = (a, b) => Math.floor(a / 9) === Math.floor(b / 9) || a % 9 === b % 9 || box(a) === box(b);

/** How many solutions a grid has, counting no further than `limit`. */
export function solutions(cells, limit = 2) {
  const g = [...cells], rows = Array(9).fill(0), cols = Array(9).fill(0), boxes = Array(9).fill(0);
  for (let i = 0; i < 81; i++) if (g[i]) {
    const bit = 1 << g[i], r = Math.floor(i / 9), c = i % 9, b = box(i);
    if ((rows[r] | cols[c] | boxes[b]) & bit) return 0;
    rows[r] |= bit; cols[c] |= bit; boxes[b] |= bit;
  }
  let found = 0;
  const go = () => {
    let best = -1, free = 0, fewest = 10;
    for (let i = 0; i < 81 && fewest > 1; i++) if (!g[i]) {
      const f = ~(rows[Math.floor(i / 9)] | cols[i % 9] | boxes[box(i)]) & 0x3fe;
      let n = 0; for (let x = f; x; x &= x - 1) n++;
      if (n < fewest) { fewest = n; best = i; free = f; }
    }
    if (best < 0) { found++; return; }
    const r = Math.floor(best / 9), c = best % 9, b = box(best);
    for (let d = 1; d <= 9 && found < limit; d++) {
      const bit = 1 << d;
      if (!(free & bit)) continue;
      g[best] = d; rows[r] |= bit; cols[c] |= bit; boxes[b] |= bit;
      go();
      g[best] = 0; rows[r] &= ~bit; cols[c] &= ~bit; boxes[b] &= ~bit;
    }
  };
  go();
  return found;
}

const CLUES = { 1: 40, 2: 37, 3: 35, 4: 33, 5: 31, 6: 30, 0: 28 };      // by day of the week, Sunday is 0
const LEVELS = { 1: 'easy', 2: 'easy', 3: 'medium', 4: 'medium', 5: 'hard', 6: 'hard', 0: 'expert' };

export function sudoku(day) {
  const [y, m, d] = day.split('-').map(Number), weekday = new Date(y, m - 1, d).getDay();
  const rnd = random(`konbi-sudoku-${day}`);
  const order = () => shuffled([0, 1, 2], rnd).flatMap((band) => shuffled([0, 1, 2], rnd).map((k) => band * 3 + k));
  const R = order(), C = order(), D = shuffled([1, 2, 3, 4, 5, 6, 7, 8, 9], rnd);
  const solution = [];
  for (const r of R) for (const c of C) solution.push(D[(3 * (r % 3) + Math.floor(r / 3) + c) % 9]);
  const given = [...solution];
  let left = 81;
  for (const i of shuffled([...Array(81).keys()], rnd)) {
    if (left <= CLUES[weekday]) break;
    const kept = given[i];
    given[i] = 0;
    if (solutions(given) === 1) left--; else given[i] = kept;
  }
  return { given, solution, level: LEVELS[weekday] };
}
