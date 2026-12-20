// An `ansi` block as the screen a terminal would end on (SPEC 6.5): 80 columns, 100 rows,
// no scrollback, nothing that blinks, links or reaches outside. Follows Chatto 0.6.0
// (apps/frontend/src/lib/ansiArt.ts, AGPL-3.0), with elements in place of HTML.
import headless from '@xterm/headless';

export const ANSI_LIMITS = { source: 10_000, pictures: 4 };
const COLUMNS = 80;
const ROWS = 100;
const PALETTE = ['#000000', '#aa0000', '#00aa00', '#aa5500', '#0000aa', '#aa00aa', '#00aaaa', '#aaaaaa',
  '#555555', '#ff5555', '#55ff55', '#ffff55', '#5555ff', '#ff55ff', '#55ffff', '#ffffff'];

/** Only numbers of the terminal's become colours: the message's text never becomes CSS. */
function colour(value, rgb) {
  if (rgb) return `#${value.toString(16).padStart(6, '0')}`;
  if (value < 16) return PALETTE[value];
  if (value >= 232) { const grey = 8 + (value - 232) * 10; return `rgb(${grey},${grey},${grey})`; }
  const cube = value - 16;
  const level = (n) => (n === 0 ? 0 : 55 + n * 40);
  return `rgb(${level(Math.floor(cube / 36))},${level(Math.floor(cube / 6) % 6)},${level(cube % 6)})`;
}

function style(cell) {
  let color = cell.isFgDefault() ? '#aaaaaa'
    : colour(cell.getFgColor() + (cell.isBold() && cell.isFgPalette() && cell.getFgColor() < 8 ? 8 : 0), cell.isFgRGB());
  let background = cell.isBgDefault() ? '#000000' : colour(cell.getBgColor(), cell.isBgRGB());
  if (cell.isInverse()) [color, background] = [background, color];
  if (cell.isInvisible()) color = background;
  if (cell.isDim()) color = `color-mix(in srgb, ${color} 50%, ${background})`;
  const lines = [cell.isUnderline() && 'underline', cell.isStrikethrough() && 'line-through', cell.isOverline() && 'overline'].filter(Boolean).join(' ');
  return { color, backgroundColor: background, ...(cell.isBold() ? { fontWeight: 'bold' } : {}), ...(cell.isItalic() ? { fontStyle: 'italic' } : {}), ...(lines ? { textDecoration: lines } : {}) };
}

/** Resolves to the screen's rows, each a list of runs { text, style }. */
export async function ansiRows(source) {
  if (source.length > ANSI_LIMITS.source) throw new Error('too long to draw');
  const terminal = new headless.Terminal({ cols: COLUMNS, rows: ROWS, scrollback: 0, convertEol: true, allowProposedApi: true, logLevel: 'off' });
  try {
    await new Promise((resolve) => terminal.write(source, resolve));
    const buffer = terminal.buffer.active;
    const rows = [];
    let last = 0;
    for (let y = 0; y < ROWS; y += 1) {
      const line = buffer.getLine(y);
      const runs = [];
      let key = null;
      for (let x = 0; x < COLUMNS; x += 1) {
        const cell = line?.getCell(x);
        if (!cell || cell.getWidth() === 0) continue;
        const look = style(cell);
        const next = JSON.stringify(look);
        if (next !== key) { key = next; runs.push({ text: '', style: look }); }
        runs.at(-1).text += cell.getChars() || ' ';
        // Painted spaces count; unused rows below the artwork don't.
        if (cell.getChars().trim() || !cell.isBgDefault() || cell.isInverse()) last = y;
      }
      rows.push(runs);
    }
    return rows.slice(0, last + 1);
  } finally { terminal.dispose(); }
}
