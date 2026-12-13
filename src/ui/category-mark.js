// A category's icon in the menu: by what its name says, else a folder; and a colour of its own,
// the same from visit to visit (theme chart tokens at 80%, as the rest of the menu).
const KINDS = [
  [/sport|foot|rugby|tennis/, 'trophy'],
  [/tech|informati|logiciel|software|computer|linux|internet|numéri|digital/, 'cpu'],
  [/sci|wissen|recherch|astro|espace|space/, 'atom'],
  [/santé|health|gesund|médec/, 'heartbeat'],
  [/écolo|environn|climat|nature|umwelt|planète/, 'leaf'],
  [/écono|financ|bourse|business|wirtschaft|argent|money|entreprise/, 'chart-line'],
  [/polit|élection|gouvern/, 'building-bank'],
  [/monde|world|international|welt|europe/, 'world'],
  [/cultur|art|livre|book|littéra|kultur/, 'palette'],
  [/ciné|film|série|movie|télé/, 'movie'],
  [/musi/, 'music'],
  [/jeu|game|gaming|spiel/, 'device-gamepad-2'],
  [/cuisine|food|gastro|essen/, 'coffee'],
  [/voyage|travel|tourism|reise/, 'plane'],
  [/auto|voiture|moto|car\b/, 'car'],
  [/local|région|ville|city|lyon|paris|france|deutschland/, 'map-pin'],
  [/podcast|audio/, 'microphone'],
  [/sécur|secur|privac|vie privée/, 'shield'],
];
const COLORS = ['--color-chart-1', '--color-chart-2', '--color-chart-3', '--color-chart-4', '--color-chart-5', '--color-warning', '--color-info'];

export function categoryMark(name) {
  const folded = String(name).toLowerCase();
  const icon = KINDS.find(([what]) => what.test(folded))?.[1] ?? 'folder';
  let sum = 0;
  for (const c of folded) sum = (sum * 31 + c.codePointAt(0)) >>> 0;
  return { icon, color: `color-mix(in srgb, var(${COLORS[sum % COLORS.length]}) 80%, transparent)` };
}
