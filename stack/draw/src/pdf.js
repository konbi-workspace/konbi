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
//                    spot {id, ok, page, x, y, width, height, rotate}   where the signature is, in
//                                                       PDF points (x, y: its lower left corner
//                                                       as seen; rotate: the page's turn, degrees)
//   Drive -> viewer: load {id, bytes: ArrayBuffer, background?, color?}
//                    page {page}
//                    zoom {to: 'in' | 'out' | 'page-width' | 'page-fit'}
//                    find {query, again?, back?}, findclose
//                    place {image: data URL of a PNG, ratio: width / height, color?}   Sign: the
//                          picture shows on the page in front, to be moved (drag, or a tap
//                          on a page) and sized (its corner) by hand
//                    where {id}  ask for the spot;  unplace  takes the picture away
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
    if (mark) return;                                    // placing a signature: a tap moves it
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

// Signing: one picture over the pages, kept as fractions of its page so that zooming and
// resizing the window keep it in place. It lives in the scrolling box, not in the page,
// whose children pdf.js clears when it draws again.
let mark = null;                                         // {el, page, fx, fy, fw, ratio}
const MIN_FW = 0.06;
const pageDiv = (n) => viewer.getPageView(n - 1)?.div;
function markSize(d) {                                   // in pixels, on page div d
  const w = mark.fw * d.clientWidth;
  return { w, h: w / mark.ratio };
}
function layoutMark() {
  const d = mark && pageDiv(mark.page);
  if (!d) return;
  const { w, h } = markSize(d);
  Object.assign(mark.el.style, { left: `${d.offsetLeft + mark.fx * d.clientWidth}px`, top: `${d.offsetTop + mark.fy * d.clientHeight}px`, width: `${w}px`, height: `${h}px` });
}
// The page under a point of the scrolling box's content, or the nearest.
function pageAt(x, y) {
  let best = 1, far = Infinity;
  for (let n = 1; n <= viewer.pagesCount; n += 1) {
    const d = pageDiv(n);
    if (!d) continue;
    const dy = y < d.offsetTop ? d.offsetTop - y : y > d.offsetTop + d.clientHeight ? y - d.offsetTop - d.clientHeight : 0;
    const dx = x < d.offsetLeft ? d.offsetLeft - x : x > d.offsetLeft + d.clientWidth ? x - d.offsetLeft - d.clientWidth : 0;
    if (dx + dy < far) { far = dx + dy; best = n; }
    if (!far) break;
  }
  return best;
}
// Put the picture's top left at (x, y) of the content, on the page under its middle, inside it.
function moveMark(x, y) {
  const { w, h } = markSize(pageDiv(mark.page));
  const n = pageAt(x + w / 2, y + h / 2);
  const d = pageDiv(n);
  mark.page = n;
  mark.fw = Math.min(w / d.clientWidth, 1);           // the same size on a page of another width
  const s = markSize(d);
  mark.fx = Math.min(Math.max((x - d.offsetLeft) / d.clientWidth, 0), Math.max(0, 1 - s.w / d.clientWidth));
  mark.fy = Math.min(Math.max((y - d.offsetTop) / d.clientHeight, 0), Math.max(0, 1 - s.h / d.clientHeight));
  layoutMark();
}
const contentPoint = (e) => {
  const r = container.getBoundingClientRect();
  return { x: e.clientX - r.left + container.scrollLeft, y: e.clientY - r.top + container.scrollTop };
};
function place(m) {
  unplace();
  const ratio = Number(m.ratio);
  if (!(ratio > 0) || !/^data:image\/png;base64,/.test(String(m.image))) return;
  const el = document.createElement('div');
  el.className = 'konbi-sign';
  el.style.setProperty('--sign-color', /^[#\w(),.\s%-]{1,64}$/.test(String(m.color || '')) ? String(m.color) : '#2563eb');
  const img = document.createElement('img');
  img.src = String(m.image); img.alt = ''; img.draggable = false;
  const grip = document.createElement('span');
  grip.className = 'konbi-sign-grip';
  el.append(img, grip);
  container.append(el);
  const page = viewer.currentPageNumber || 1;
  const d = pageDiv(page);
  // Bottom right, as signatures go; never taller than a quarter of the page.
  const fw = Math.max(MIN_FW, Math.min(0.32, (0.25 * d.clientHeight * ratio) / d.clientWidth));
  mark = { el, page, fx: 0.68 - fw / 2, fy: 0.72, fw, ratio };
  const { w, h } = markSize(d);
  mark.fx = Math.min(mark.fx, 1 - w / d.clientWidth);
  mark.fy = Math.min(mark.fy, 1 - h / d.clientHeight);
  layoutMark();
  // Drag the picture; drag its corner to size it.
  el.addEventListener('pointerdown', (e) => {
    e.preventDefault(); e.stopPropagation();
    el.setPointerCapture(e.pointerId);
    const start = contentPoint(e);
    const box = { x: el.offsetLeft, y: el.offsetTop, w: el.offsetWidth };
    const sizing = e.target === grip;
    const onMove = (ev) => {
      const p = contentPoint(ev);
      if (sizing) {
        const dd = pageDiv(mark.page);
        const room = Math.min(dd.offsetLeft + dd.clientWidth - box.x, (dd.offsetTop + dd.clientHeight - box.y) * mark.ratio);
        mark.fw = Math.min(Math.max(box.w + p.x - start.x, MIN_FW * dd.clientWidth), room) / dd.clientWidth;
        layoutMark();
      } else moveMark(box.x + p.x - start.x, box.y + p.y - start.y);
    };
    const onUp = () => { el.removeEventListener('pointermove', onMove); el.removeEventListener('pointerup', onUp); el.removeEventListener('pointercancel', onUp); };
    el.addEventListener('pointermove', onMove);
    el.addEventListener('pointerup', onUp);
    el.addEventListener('pointercancel', onUp);
  });
}
function unplace() { mark?.el.remove(); mark = null; }
// A tap on a page brings the picture there (a drag still scrolls or selects).
let tapFrom = null;
container.addEventListener('pointerdown', (e) => { tapFrom = mark && !mark.el.contains(e.target) ? { x: e.clientX, y: e.clientY } : null; });
container.addEventListener('pointerup', (e) => {
  if (!mark || !tapFrom || mark.el.contains(e.target) || Math.hypot(e.clientX - tapFrom.x, e.clientY - tapFrom.y) > 8) return;
  const p = contentPoint(e);
  const { w, h } = markSize(pageDiv(mark.page));
  moveMark(p.x - w / 2, p.y - h / 2);
});
for (const name of ['scalechanging', 'pagesinit', 'pagerendered']) eventBus.on(name, () => requestAnimationFrame(layoutMark));
// Where it is, in the page's own units: its lower left corner as seen, and its size.
function spot(id) {
  const view = mark && viewer.getPageView(mark.page - 1);
  if (!view) { send({ type: 'spot', id, ok: false }); return; }
  const v = view.viewport;
  const left = mark.fx * v.width, top = mark.fy * v.height;
  const w = mark.fw * v.width, h = w / mark.ratio;
  const [x0, y0] = v.convertToPdfPoint(left, top + h);
  const [x1, y1] = v.convertToPdfPoint(left + w, top + h);
  const [x2, y2] = v.convertToPdfPoint(left, top);
  send({ type: 'spot', id, ok: true, page: mark.page, x: x0, y: y0, width: Math.hypot(x1 - x0, y1 - y0), height: Math.hypot(x2 - x0, y2 - y0), rotate: ((v.rotation % 360) + 360) % 360 });
}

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
  else if (m.type === 'place') place(m);
  else if (m.type === 'where') spot(m.id);
  else if (m.type === 'unplace') unplace();
});

await setupWorker();
send({ type: 'ready' });
