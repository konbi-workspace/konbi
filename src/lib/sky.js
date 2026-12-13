// The moon and the zodiac for a date, worked out here (no service): the mean positions of the sun
// and moon with their largest corrections, good to about a degree. Plus the compass.
const rad = (d) => (d * Math.PI) / 180;
const turn = (d) => ((d % 360) + 360) % 360;
const J2000 = Date.UTC(2000, 0, 1, 12);

export function positions(date) {
  const d = (date.getTime() - J2000) / 86_400_000;
  const g = rad(357.529 + 0.98560028 * d);
  const sun = turn(280.459 + 0.98564736 * d + 1.915 * Math.sin(g) + 0.02 * Math.sin(2 * g));
  const moon = turn(218.316 + 13.176396 * d + 6.289 * Math.sin(rad(134.963 + 13.064993 * d)));
  return { sun, moon };
}

export const PHASES = ['new', 'waxingCrescent', 'firstQuarter', 'waxingGibbous', 'full', 'waningGibbous', 'lastQuarter', 'waningCrescent'];
export const SIGNS = ['aries', 'taurus', 'gemini', 'cancer', 'leo', 'virgo', 'libra', 'scorpio', 'sagittarius', 'capricorn', 'aquarius', 'pisces'];
export const SYMBOLS = ['♈', '♉', '♊', '♋', '♌', '♍', '♎', '♏', '♐', '♑', '♒', '♓'];

export function moon(date) {
  const { sun, moon: at } = positions(date);
  const angle = turn(at - sun);                              // 0 new, 180 full
  return { angle, lit: Math.round(((1 - Math.cos(rad(angle))) / 2) * 100), phase: PHASES[Math.round(angle / 45) % 8], sign: Math.floor(at / 30) };
}
export const sunSign = (date) => Math.floor(positions(date).sun / 30);

/** Where the wind comes from, as one of eight points. */
export const POINTS = ['n', 'ne', 'e', 'se', 's', 'sw', 'w', 'nw'];
export const point = (degrees) => POINTS[Math.round(turn(degrees) / 45) % 8];
