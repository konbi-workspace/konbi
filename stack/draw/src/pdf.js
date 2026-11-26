// konbi PDF viewer, embedded by Drive. Protocol (postMessage, '*' + source check by
// the parent, as for the whiteboard): {konbipdf:1, id, type}
//   viewer -> Drive: {type:'ready'}
//   Drive -> viewer: {type:'load', bytes: ArrayBuffer, dark?} -> reply {type:'reply', id, ok, pages}
// The file never leaves the browser; pages render as they scroll into view.
import * as pdfjs from 'pdfjs-dist';
import workerUrl from 'pdfjs-dist/build/pdf.worker.min.mjs?url';

const $ = (id) => document.getElementById(id);
const parentWin = window.parent;
const send = (msg) => parentWin.postMessage({ konbipdf: 1, ...msg }, '*');
let doc = null, scale = 0, fitWidth = true;

// Bulwark's sandbox gives this frame an opaque origin: a worker can't load from our
// URL, but one made from a blob of the same script can.
async function setupWorker() {
  try {
    const code = await (await fetch(workerUrl)).text();
    pdfjs.GlobalWorkerOptions.workerSrc = URL.createObjectURL(new Blob([code], { type: 'text/javascript' }));
  } catch { pdfjs.GlobalWorkerOptions.workerSrc = workerUrl; }
}

const observer = new IntersectionObserver((entries) => {
  for (const e of entries) if (e.isIntersecting) { observer.unobserve(e.target); void draw(e.target); }
}, { rootMargin: '600px 0px' });

async function draw(box) {
  const page = await doc.getPage(Number(box.dataset.n));
  const vp = page.getViewport({ scale: box._scale * (window.devicePixelRatio || 1) });
  const canvas = document.createElement('canvas');
  canvas.width = Math.floor(vp.width); canvas.height = Math.floor(vp.height);
  box.replaceChildren(canvas);
  await page.render({ canvasContext: canvas.getContext('2d'), viewport: vp }).promise;
}

async function layout() {
  const first = await doc.getPage(1);
  const base = first.getViewport({ scale: 1 });
  if (fitWidth) scale = Math.min(2, Math.max(0.3, (window.innerWidth - 32) / base.width));
  $('zoom').textContent = Math.round(scale * 100) + '%';
  const pages = $('pages'); pages.replaceChildren(); observer.disconnect();
  for (let n = 1; n <= doc.numPages; n++) {
    const p = n === 1 ? first : await doc.getPage(n);
    const v = p.getViewport({ scale });
    const box = document.createElement('div');
    box.className = 'page'; box.dataset.n = n; box._scale = scale;
    box.style.width = v.width + 'px'; box.style.aspectRatio = `${v.width} / ${v.height}`;
    pages.appendChild(box); observer.observe(box);
  }
}

$('in').onclick = () => { fitWidth = false; scale = Math.min(4, scale * 1.25); void layout(); };
$('out').onclick = () => { fitWidth = false; scale = Math.max(0.25, scale / 1.25); void layout(); };
$('fit').onclick = () => { fitWidth = true; void layout(); };
let resizeTimer;
window.addEventListener('resize', () => { if (doc && fitWidth) { clearTimeout(resizeTimer); resizeTimer = setTimeout(layout, 200); } });

window.addEventListener('message', async (e) => {
  if (e.source !== parentWin) return;
  const m = e.data;
  if (!m || m.konbipdf !== 1 || m.type !== 'load') return;
  document.body.classList.toggle('dark', !!m.dark);
  try {
    doc = await pdfjs.getDocument({ data: new Uint8Array(m.bytes), isEvalSupported: false }).promise;
    $('msg').hidden = true; $('bar').hidden = false;
    $('count').textContent = `${doc.numPages} page${doc.numPages > 1 ? 's' : ''}`;
    await layout();
    send({ type: 'reply', id: m.id, ok: true, pages: doc.numPages });
  } catch (err) {
    $('msg').textContent = err?.name === 'PasswordException' ? 'This PDF is protected by a password.' : 'This PDF could not be opened.';
    send({ type: 'reply', id: m.id, ok: false, error: String(err?.message || err), password: err?.name === 'PasswordException' });
  }
});

await setupWorker();
send({ type: 'ready' });
