// konbi PDF viewer, embedded by Drive: pdf.js with its own viewer components, so text can be
// selected and copied, searched, and links followed. Drive draws the controls; this frame
// only shows the pages. Protocol (postMessage, '*' + source check by the parent, as for the
// whiteboard): {konbipdf:1, type, ...}
//   viewer -> Drive: ready
//                    reply {id, ok, pages, password?}   after load
//                    state {page, pages, percent, fit}  fit: 'page-width' | 'page-fit' | null
//                    found {current, total, state}      state: 'pending' | 'found' | 'none'
//                    link {url}                         a web or mail link was clicked
//                    key {key: 'find' | 'escape'}       keys Drive acts on
//   Drive -> viewer: load {id, bytes: ArrayBuffer, background?, color?}
//                    page {page}
//                    zoom {to: 'in' | 'out' | 'page-width' | 'page-fit'}
//                    find {query, again?, back?}, findclose
// The file never leaves the browser; pages are drawn as they scroll into view.
import * as pdfjs from 'pdfjs-dist';                    // first: the viewer takes it from globalThis
import { EventBus, PDFFindController, PDFLinkService, PDFViewer } from 'pdfjs-dist/web/pdf_viewer.mjs';
import 'pdfjs-dist/web/pdf_viewer.css';
import workerUrl from 'pdfjs-dist/build/pdf.worker.min.mjs?url';

const $ = (id) => document.getElementById(id);
const parentWin = window.parent;
const send = (msg) => parentWin.postMessage({ konbipdf: 1, ...msg }, '*');
// Copied next to the page by the Dockerfile: character maps, fonts and note pictures.
const asset = (folder) => new URL(`/${folder}/`, window.location.href).href;
const MAX_FIT = 2;                                       // a wide screen needn't show a page larger

// Bulwark's sandbox gives this frame an opaque origin: a worker can't load from our
// URL, but one made from a blob of the same script can.
async function setupWorker() {
  try {
    const code = await (await fetch(workerUrl)).text();
    pdfjs.GlobalWorkerOptions.workerSrc = URL.createObjectURL(new Blob([code], { type: 'text/javascript' }));
  } catch { pdfjs.GlobalWorkerOptions.workerSrc = workerUrl; }
}

const container = $('view');
const eventBus = new EventBus();
const linkService = new PDFLinkService({ eventBus });
const findController = new PDFFindController({ eventBus, linkService });
const viewer = new PDFViewer({
  container, viewer: $('pages'), eventBus, linkService, findController,
  annotationMode: pdfjs.AnnotationMode.ENABLE,           // links and notes; forms aren't filled here
  imageResourcesPath: asset('images'),
});
linkService.setViewer(viewer);
let doc = null;

const fits = ['page-width', 'page-fit'];
let fit = 'page-width';
function sendState() {
  if (doc) send({ type: 'state', page: viewer.currentPageNumber, pages: viewer.pagesCount, percent: Math.round(viewer.currentScale * 100), fit });
}
function fitTo(value) {
  viewer.currentScaleValue = value;
  if (value === 'page-width' && viewer.currentScale > MAX_FIT) viewer.currentScale = MAX_FIT;
  fit = value;
  sendState();
}
function zoom(to) {
  if (fits.includes(to)) { fitTo(to); return; }
  fit = null;
  if (to === 'in') viewer.increaseScale(); else if (to === 'out') viewer.decreaseScale();
  sendState();
}

eventBus.on('pagesinit', () => fitTo('page-width'));
eventBus.on('pagechanging', sendState);
eventBus.on('scalechanging', sendState);
let resizing;
new ResizeObserver(() => {
  clearTimeout(resizing);
  resizing = setTimeout(() => { if (doc && fit) fitTo(fit); }, 150);
}).observe(container);

let findState = 'pending';
const found = (matches) => send({ type: 'found', current: matches?.current ?? 0, total: matches?.total ?? 0, state: findState });
eventBus.on('updatefindcontrolstate', (e) => { findState = e.state === 3 ? 'pending' : e.state === 1 ? 'none' : 'found'; found(e.matchesCount); });
eventBus.on('updatefindmatchescount', (e) => { if (e.matchesCount?.total) findState = 'found'; found(e.matchesCount); });
const find = ({ query, again, back }) => eventBus.dispatch('find', {
  source: window, type: again ? 'again' : '', query: String(query || ''),
  caseSensitive: false, entireWord: false, highlightAll: true, findPrevious: !!back, matchDiacritics: false,
});

// A sandboxed frame can't open a tab: outside links are Drive's to open. Links within the
// document are pdf.js's own.
for (const type of ['click', 'auxclick']) {
  container.addEventListener(type, (e) => {
    const href = e.target.closest?.('a[href]')?.getAttribute('href');
    if (href === undefined || href === null || href.startsWith('#')) return;
    e.preventDefault();
    if (type === 'click' && /^(https?|mailto):/i.test(href)) send({ type: 'link', url: href });
  }, true);
}

window.addEventListener('keydown', (e) => {
  const command = e.ctrlKey || e.metaKey;
  const key = e.key.toLowerCase();
  if (command && key === 'f') { parentWin.focus(); send({ type: 'key', key: 'find' }); }   // Drive's search box takes the keys
  else if (e.key === 'Escape') send({ type: 'key', key: 'escape' });
  else if (command && (key === '+' || key === '=')) zoom('in');
  else if (command && key === '-') zoom('out');
  else if (command && key === '0') zoom('page-width');
  else return;
  e.preventDefault();
});
// The wheel scrolls; with Shift (or Ctrl, which is also a touchpad's pinch) it zooms the
// pages, not the whole webmail. Some browsers report a turn with Shift held as sideways.
container.addEventListener('wheel', (e) => {
  if (!(e.shiftKey || e.ctrlKey) || !doc) return;
  e.preventDefault();
  fit = null;
  viewer.updateScale({ scaleFactor: Math.min(1.25, Math.max(0.8, Math.exp(-(e.deltaY || e.deltaX) * (e.deltaMode ? 33 : 1) / 300))), origin: [e.clientX, e.clientY] });
}, { passive: false });

async function load(m) {
  document.body.style.background = String(m.background || '');
  document.body.style.color = String(m.color || '');
  try {
    doc = await pdfjs.getDocument({
      data: new Uint8Array(m.bytes), isEvalSupported: false,
      cMapUrl: asset('cmaps'), cMapPacked: true, standardFontDataUrl: asset('standard_fonts'),
    }).promise;
    $('msg').hidden = true;
    viewer.setDocument(doc);
    linkService.setDocument(doc, null);
    send({ type: 'reply', id: m.id, ok: true, pages: doc.numPages });
  } catch (err) {
    $('msg').textContent = err?.name === 'PasswordException' ? 'This PDF is protected by a password.' : 'This PDF could not be opened.';
    send({ type: 'reply', id: m.id, ok: false, error: String(err?.message || err), password: err?.name === 'PasswordException' });
  }
}

window.addEventListener('message', (e) => {
  if (e.source !== parentWin) return;
  const m = e.data;
  if (!m || m.konbipdf !== 1) return;
  if (m.type === 'load') void load(m);
  else if (!doc) return;
  else if (m.type === 'page') { viewer.currentPageNumber = Math.min(doc.numPages, Math.max(1, Number(m.page) || 1)); sendState(); }
  else if (m.type === 'zoom') zoom(m.to);
  else if (m.type === 'find') find(m);
  else if (m.type === 'findclose') eventBus.dispatch('findbarclose', { source: window });
});

await setupWorker();
send({ type: 'ready' });
