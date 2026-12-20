// Through the year, a small motif takes the place of the wall's dots on a few days: flakes,
// cherry petals, eggs… All in one mid grey, translucent, so they stay quiet and read on light and dark.
const GREY = '#8b95a7';
const at = (x, y, s, body, turn = 0) => `<g transform='translate(${x} ${y}) rotate(${turn}) scale(${s})'>${body}</g>`;
const stroke = (colour, d, width = 1) => `<path d='${d}' fill='none' stroke='${colour}' stroke-width='${width}' stroke-linecap='round' stroke-linejoin='round'/>`;
const fill = (colour, d) => `<path d='${d}' fill='${colour}'/>`;

const flake = stroke('#8b95a7', 'M-4 0h8M-2-3.5l4 7M2-3.5l-4 7');
const petal = fill('#e8799f', 'M0 5C-4 2-5-3-2-5L0-3 2-5C5-3 4 2 0 5Z');
const tree = fill('#3f9d57', 'M0-7L4-1H2L5 4H-5L-2-1H-4Z') + fill('#a0703c', 'M-1 4h2v2h-2Z');
const burst = (c) => stroke(c, 'M0-6v3M0 3v3M-6 0h3M3 0h3M-4-4l2 2M2 2l2 2M4-4l-2 2M-2 2l-2 2');
const heart = fill('#d9546b', 'M0 4C-6 0-5-5-2-5Q0-5 0-2Q0-5 2-5C5-5 6 0 0 4Z');
const egg = (c) => fill(c, 'M0-6C3-6 4.500-1 4.500 1.500A4.500 4.500 0 0 1-4.500 1.500C-4.500-1-3-6 0-6Z') + stroke('#ffffff', 'M-4 1l2-2 2 2 2-2 2 2');
const fish = fill('#3b8fc4', 'M-6 0C-3-4 2-4 4 0C2 4-3 4-6 0ZM3 0l4-3v6Z');
const bell = stroke('#4f9d5d', 'M-4 6Q-5-5 4-6') + fill('#7fb08a', 'M-4-2a2 2 0 0 1 4 0ZM0-4a2 2 0 0 1 4 0ZM-5 3a2 2 0 0 1 4 0Z');
const star = fill('#c9a227', 'M0-4L1-1L4 0L1 1L0 4L-1 1L-4 0L-1-1Z');
const beam = (c) => stroke(c, 'M-5 5L5-5', 2) + stroke('#8b95a7', 'M-7 7l2-2', 3);
const note = stroke('#7f6fd0', 'M-2 4V-5l6-1.500v9') + fill('#7f6fd0', 'M-4 2.500a2.200 1.800 0 1 0 .100 0ZM2 1a2.200 1.800 0 1 0 .100 0Z');
const pencil = fill('#d9a32b', 'M-6 3L3-6l3 3L-3 6Z') + fill('#8b95a7', 'M-6 3l3 3-4 1Z');
const leaf = (c) => fill(c, 'M0-6C5-3 4 3 0 5C-4 3-5-3 0-6Z') + stroke(c, 'M0 3v4');
const pumpkin = fill('#e07b24', 'M0-3C6-6 8 5 2 5H-2C-8 5-6-6 0-3Z') + stroke('#4f7d3a', 'M0-3V-6', 1.5);
const bat = fill('#7a6c94', 'M0-2L1-4L2-2C4-4 7-4 8-1C6-1 5 0 4 2C3 0 1 1 0 3C-1 1-3 0-4 2C-5 0-6-1-8-1C-7-4-4-4-2-2L-1-4Z');

// Three places in a 72 px tile.
const PLACES = [[14, 15, 1, 0], [50, 34, 0.8, 25], [25, 57, 0.65, -30]];
const grey = (svg) => svg.replace(/#(?!ffffff)[0-9a-f]{6}/g, GREY);
const tile = (motifs) => grey(`<svg xmlns='http://www.w3.org/2000/svg' width='72' height='72' opacity='.5'>${PLACES.map(([x, y, s, turn], i) => at(x, y, s, motifs[i % motifs.length], turn)).join('')}</svg>`);

/** Easter Sunday of a year (Gregorian, the anonymous algorithm). */
export function easter(year) {
  const a = year % 19, b = Math.floor(year / 100), c = year % 100;
  const h = (19 * a + b - Math.floor(b / 4) - Math.floor((b - Math.floor((b + 8) / 25) + 1) / 3) + 15) % 30;
  const l = (32 + 2 * (b % 4) + 2 * Math.floor(c / 4) - h - (c % 4)) % 7;
  const n = h + l - 7 * Math.floor((a + 11 * h + 22 * l) / 451) + 114;
  return new Date(year, Math.floor(n / 31) - 1, (n % 31) + 1);
}

// [name, first day, last day, motifs], days as month * 100 + day. The first match wins: a feast
// comes before the season around it.
export const SEASONS = [
  ['nouvel-an', 1231, 1231, [burst('#c9a227'), burst('#d9546b'), burst('#3b8fc4')]],
  ['nouvel-an', 101, 101, [burst('#c9a227'), burst('#d9546b'), burst('#3b8fc4')]],
  ['noel', 1220, 1226, [tree, flake, star]],
  ['neige', 1201, 1230, [flake]],
  ['neige', 102, 106, [flake]],
  ['saint-valentin', 212, 214, [heart]],
  ['poisson-d-avril', 401, 401, [fish]],
  ['sakura', 320, 415, [petal]],
  ['muguet', 501, 501, [bell]],
  ['may-the-4th', 504, 504, [beam('#3b8fc4'), star, beam('#4f9d5d')]],
  ['musique', 621, 621, [note]],
  ['14-juillet', 713, 714, [burst('#3b6fd0'), burst('#9aa0ad'), burst('#d9464f')]],
  ['rentree', 901, 907, [pencil]],
  ['halloween', 1025, 1031, [pumpkin, bat, pumpkin]],
  ['automne', 922, 1115, [leaf('#d98c2b'), leaf('#b5562f'), leaf('#a8862c')]],
];
const EASTER = [egg('#c56fb4'), egg('#4aa3a0'), egg('#d9a32b')];

/** The motif of a day: [name, motifs], or null. */
export function seasonOf(date = new Date()) {
  const sunday = easter(date.getFullYear());
  // From Good Friday to Easter Monday, whatever else falls then.
  const from = Math.round((new Date(date.getFullYear(), date.getMonth(), date.getDate()) - sunday) / 86400000);
  if (from >= -2 && from <= 1) return ['paques', EASTER];
  const day = (date.getMonth() + 1) * 100 + date.getDate();
  const found = SEASONS.find(([, first, last]) => day >= first && day <= last);
  return found ? [found[0], found[3]] : null;
}

export const tileOf = tile;
export function season(date) {
  const found = seasonOf(date);
  return found ? { backgroundImage: `url("data:image/svg+xml,${encodeURIComponent(tile(found[1]))}")`, backgroundSize: '72px 72px' } : null;
}
