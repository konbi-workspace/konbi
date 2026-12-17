// konbi page picker, embedded by Drive: a PDF's pages as thumbnails, to tick the ones wanted.
// Protocol (postMessage, '*' + source check by the parent, as for the viewer): {konbipdf:1, type, ...}
//   picker -> Drive: ready
//                    reply {id, ok, pages}     after load
//                    picked {pages}            a page was ticked or unticked; in page order
//   Drive -> picker: load {id, bytes: ArrayBuffer, selected?: [n], background?, color?}
//                    select {pages}            what is typed in Drive
//                    turn {turns}              how much each page is turned (0, 90, 180, 270), first page first
// The file never leaves the browser; a thumbnail is drawn when it scrolls into view.
import * as pdfjs from 'pdfjs-dist';
import workerUrl from 'pdfjs-dist/build/pdf.worker.min.mjs?url';

const send = (msg) => window.parent.postMessage({ konbipdf: 1, ...msg }, '*');
const asset = (folder) => new URL(`/${folder}/`, window.location.href).href;
const WIDTH = 150;                                       // CSS pixels a thumbnail is drawn for
const list = document.getElementById('pages');
let chosen = new Set();
let turns = [];                                          // shown only: the file is Drive's to change
let doc = null;

async function setupWorker() {                           // as in pdf.js: the frame's origin is opaque
  try {
    const code = await (await fetch(workerUrl)).text();
    pdfjs.GlobalWorkerOptions.workerSrc = URL.createObjectURL(new Blob([code], { type: 'text/javascript' }));
  } catch { pdfjs.GlobalWorkerOptions.workerSrc = workerUrl; }
}

// A page turned on its side is shrunk so that it stays inside its box.
function turn(button) {
  const sheet = button.firstChild; const canvas = sheet.firstChild;
  if (!canvas) return;
  const angle = turns[Number(button.dataset.page) - 1] || 0;
  const fit = angle % 180 ? Math.min(1, sheet.clientWidth / canvas.clientHeight, sheet.clientHeight / canvas.clientWidth) : 1;
  canvas.style.transform = angle ? `rotate(${angle}deg) scale(${fit})` : '';
}
const show = () => { for (const b of list.children) { b.setAttribute('aria-pressed', String(chosen.has(Number(b.dataset.page)))); turn(b); } };

let queue = Promise.resolve();                           // one page drawn at a time
const draw = (button) => { queue = queue.then(async () => {
  const page = await doc.getPage(Number(button.dataset.page));
  const scale = (WIDTH / page.getViewport({ scale: 1 }).width) * Math.min(2, window.devicePixelRatio || 1);
  const viewport = page.getViewport({ scale });
  const canvas = document.createElement('canvas');
  canvas.width = Math.ceil(viewport.width); canvas.height = Math.ceil(viewport.height);
  await page.render({ canvas, canvasContext: canvas.getContext('2d'), viewport }).promise;
  button.firstChild.replaceChildren(canvas);
  turn(button);
}).catch(() => {}); };
const seen = new IntersectionObserver((entries) => {
  for (const e of entries) if (e.isIntersecting) { seen.unobserve(e.target); draw(e.target); }
}, { rootMargin: '200px' });

async function load({ id, bytes, selected, background, color }) {
  if (background) document.body.style.background = background;
  if (color) document.body.style.setProperty('--pick-color', color);
  try {
    await setupWorker();
    doc = await pdfjs.getDocument({ data: new Uint8Array(bytes), cMapUrl: asset('cmaps'), cMapPacked: true, standardFontDataUrl: asset('standard_fonts') }).promise;
  } catch { send({ type: 'reply', id, ok: false }); return; }
  chosen = new Set(selected || []);
  turns = [];
  list.replaceChildren(...Array.from({ length: doc.numPages }, (_, i) => {
    const button = document.createElement('button');
    button.type = 'button'; button.dataset.page = String(i + 1);
    const sheet = document.createElement('span'); sheet.className = 'sheet';
    button.append(sheet, String(i + 1));
    button.onclick = () => {
      if (!chosen.delete(i + 1)) chosen.add(i + 1);
      show();
      send({ type: 'picked', pages: [...chosen].sort((a, b) => a - b) });
    };
    return button;
  }));
  show();
  for (const button of list.children) seen.observe(button);
  send({ type: 'reply', id, ok: true, pages: doc.numPages });
}

window.addEventListener('message', (e) => {
  if (e.source !== window.parent || e.data?.konbipdf !== 1) return;
  if (e.data.type === 'load') void load(e.data);
  else if (e.data.type === 'select') { chosen = new Set(e.data.pages || []); show(); }
  else if (e.data.type === 'turn') { turns = e.data.turns || []; show(); }
});
send({ type: 'ready' });
