// konbi spreadsheet editor (open-xlsx-editor), embedded by Drive for .xlsx and .xlsm.
// Same protocol as the Markdown editor, key 'konbisheet' (messages { konbisheet: 1, id, type }):
//   host -> editor: init {theme, user, colors}, load {bytes, name}, new {name},
//                   export -> {bytes}, markSaved
//   editor -> host: ready, dirty {dirty}, saveRequest (Ctrl+S), download {name, bytes} (Save As)
// The page fetches nothing but its own files (the policy in sheet.html).
// The editor's built file is used as published; the Dockerfile checks it is the one reviewed.
import { mountXlsxEditor } from '../node_modules/open-xlsx-editor/dist/open-xlsx-editor.js';
import '../node_modules/open-xlsx-editor/dist/open-xlsx-editor.css';
// Carlito has Calibri's widths: without either, amounts show as ########.
import '@fontsource/carlito/400.css';
import '@fontsource/carlito/400-italic.css';
import '@fontsource/carlito/700.css';
import '@fontsource/carlito/700-italic.css';
import './sheet.css';

const KEY = 'konbisheet';
const NARROW = 480; // a phone: the ribbon would take the screen, cells and formula bar only
const send = (msg, transfer) => window.parent.postMessage({ [KEY]: 1, ...msg }, '*', transfer || []);
const host = document.getElementById('sheet');
let editor = null;
let options = { theme: matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light', author: undefined, colors: {} };
// Edits are counted, so what is typed while a save is on its way stays "unsaved".
let edits = 0, savedAt = 0, exportedAt = 0, dirty = false;

function mark() {
  const now = edits !== savedAt;
  if (now !== dirty) { dirty = now; send({ type: 'dirty', dirty: now }); }
}

/** A colour from the host, if it is one: nothing else goes into the page's style. */
const colour = (v) => (typeof v === 'string' && CSS.supports('color', v) ? v : null);

function paint() {
  const root = host.querySelector('.oxe-root');
  const { primary, muted, foreground, border } = options.colors;
  const set = (name, v) => { if (colour(v)) root.style.setProperty(name, v); };
  for (const name of ['--oxe-sel', '--oxe-accent', '--oxe-focus']) set(name, primary);
  if (colour(primary)) set('--oxe-sel-fill', `color-mix(in srgb, ${primary} 12%, transparent)`);
  set('--oxe-head-bg', muted); set('--oxe-head-fg', foreground); set('--oxe-head-line', border);
}

function mount() {
  editor?.destroy();
  host.replaceChildren();
  editor = mountXlsxEditor(host, {
    theme: options.theme, author: options.author, ribbon: 'simple', toolbar: window.innerWidth >= NARROW,
    onChange: () => { edits += 1; mark(); },
    // Save As: the file goes to the webmail, which downloads it.
    onSave: (file) => { const bytes = file.bytes.slice().buffer; send({ type: 'download', name: file.fileName, bytes }, [bytes]); },
  });
  paint();
  return editor;
}

/** Some programs save a formula with an empty result ("<v />"), which the editor leaves
 *  blank on opening: work the formulas out then, as Excel would. Not an edit. */
function workOut() {
  const book = editor.workbook;
  const blankResult = book.sheets.some((s, i) => s.kind === 'worksheet'
    && [...book.sheet(i).cells.values()].some((row) => [...row.values()].some((c) => c.f != null && c.v == null)));
  if (!blankResult) return;
  book.calculate();
  editor.grid.refresh();
}

async function open(bytes, name) {
  // The widths of the cells' text are measured as the sheet is drawn: the font first.
  await Promise.all(['400', 'italic 400', '700', 'italic 700'].map((f) => document.fonts.load(`${f} 15px Carlito`).catch(() => null)));
  if (!(await mount().open(bytes, name))) throw new Error('This workbook needs its password.');
  workOut();
  edits = savedAt = exportedAt = 0; dirty = false;
  send({ type: 'dirty', dirty: false });
}

/** An empty workbook of one sheet: what the editor makes of an empty text file. */
async function blank(name) {
  await open(new Uint8Array(0), 'Sheet1.csv');
  await open(editor.save(), name);
}

/** The workbook's bytes, with whatever is still being typed in a cell. */
async function exported() {
  document.activeElement?.blur?.(); // leaving the cell enters it
  await new Promise((r) => setTimeout(r, 0));
  exportedAt = edits;
  return editor.save().slice().buffer;
}

// One request at a time, in order: opening a file takes a moment.
let queue = Promise.resolve();
window.addEventListener('message', (e) => {
  if (e.source !== window.parent) return;
  const m = e.data;
  if (!m || m[KEY] !== 1 || !m.type) return;
  const reply = (body = {}, transfer) => send({ id: m.id, type: 'reply', ok: true, ...body }, transfer);
  queue = queue.then(async () => {
    if (m.type === 'init') {
      if (m.theme === 'dark' || m.theme === 'light') options.theme = m.theme;
      options.author = m.user?.name || undefined;
      options.colors = m.colors || {};
      reply();
    } else if (m.type === 'load') {
      const bytes = new Uint8Array(m.bytes);
      await (bytes.length ? open(bytes, m.name) : blank(m.name)); // an empty file is a new one
      reply();
    } else if (m.type === 'new') { await blank(m.name); reply(); }
    else if (m.type === 'export') { const bytes = await exported(); reply({ bytes }, [bytes]); }
    else if (m.type === 'markSaved') { savedAt = exportedAt; mark(); reply(); }
    else send({ id: m.id, type: 'reply', error: `unknown request ${m.type}` });
  }).catch((err) => send({ id: m.id, type: 'reply', error: String(err?.message || err) }));
});
window.addEventListener('keydown', (e) => {
  if ((e.ctrlKey || e.metaKey) && !e.altKey && e.key.toLowerCase() === 's') { e.preventDefault(); e.stopPropagation(); send({ type: 'saveRequest' }); }
}, true);
send({ type: 'ready', protocol: 1 });
