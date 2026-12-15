// A picture in Drive's preview (SPEC F14): fitted at first; click for actual size, Shift +
// wheel or two fingers to zoom, wheel or drag to move around, a button to turn it. The controls go in
// the preview's toolbar, like the PDF reader's. Geometry in lib/zoom.js.

import { createElement as h, useEffect, useRef, useState } from 'react';
import { Text, ToolbarButton } from '@plugin-host/ui';
import { FITTED, ZOOM_STEP, pan, rotate, scaleOf, toggle, wheel, zoomBy } from '../lib/zoom.js';

const CLICK = 4;                                        // px a click may move

/** {controls, body}: empty until `url` is there. */
export function useImageViewer({ api, url, name }) {
  const t = api.i18n.t;
  const [view, setView] = useState(FITTED);
  const [picture, setPicture] = useState({ w: 0, h: 0 });
  const [box, setBox] = useState({ w: 0, h: 0 });
  const [node, setNode] = useState(null);
  const size = useRef({}); size.current = { picture, box };
  const fingers = useRef(new Map());
  const moved = useRef(0);
  useEffect(() => { setView(FITTED); setPicture({ w: 0, h: 0 }); }, [url]);
  useEffect(() => {
    if (!node) return undefined;
    const measure = () => setBox({ w: node.clientWidth, h: node.clientHeight });
    measure();
    // Not passive: the wheel moves or zooms the picture, not the page.
    const onWheel = (e) => {
      e.preventDefault();
      const { picture: p, box: b } = size.current;
      const { factor, dx, dy } = wheel(e);
      const at = from(node, e);
      setView((v) => (factor ? zoomBy(v, factor, p, b, at) : pan(v, dx, dy, p, b)));
    };
    node.addEventListener('wheel', onWheel, { passive: false });
    const watch = typeof ResizeObserver === 'function' ? new ResizeObserver(measure) : null;
    watch?.observe(node);
    return () => { node.removeEventListener('wheel', onWheel); watch?.disconnect(); };
  }, [node]);

  if (!url) return { controls: null, body: null };
  const ready = picture.w > 0;
  const scale = ready ? scaleOf(view, picture, box) : 1;
  const zoom = (factor) => setView((v) => zoomBy(v, factor, picture, box));
  const down = (e) => {
    e.currentTarget.setPointerCapture?.(e.pointerId);
    if (!fingers.current.size) moved.current = 0;
    fingers.current.set(e.pointerId, { x: e.clientX, y: e.clientY });
  };
  const move = (e) => {
    const last = fingers.current.get(e.pointerId);
    if (!last) return;
    const now = { x: e.clientX, y: e.clientY };
    const others = [...fingers.current].filter(([id]) => id !== e.pointerId).map(([, p]) => p);
    fingers.current.set(e.pointerId, now);
    moved.current += Math.hypot(now.x - last.x, now.y - last.y);
    if (!others.length) { setView((v) => pan(v, now.x - last.x, now.y - last.y, picture, box)); return; }
    const other = others[0];
    const before = Math.hypot(last.x - other.x, last.y - other.y);
    const after = Math.hypot(now.x - other.x, now.y - other.y);
    moved.current += CLICK;                             // two fingers never click
    if (before) setView((v) => zoomBy(v, after / before, picture, box, from(node, { clientX: (now.x + other.x) / 2, clientY: (now.y + other.y) / 2 })));
  };
  const up = (e) => {
    const was = fingers.current.delete(e.pointerId);
    if (was && e.type === 'pointerup' && !fingers.current.size && moved.current < CLICK && ready) setView((v) => toggle(v, picture, box, from(node, e)));
  };
  const button = (icon, key, onClick, more) => h(ToolbarButton, { icon, label: t(key), compact: true, onClick, disabled: !ready, ...more });
  const controls = h('div', { 'data-testid': 'image-controls', style: { display: 'flex', alignItems: 'center', gap: 2, flex: 'none' } },
    button('zoom-out', 'view.pdfZoomOut', () => zoom(1 / ZOOM_STEP)),
    h('span', { 'data-testid': 'image-percent', style: { minWidth: 44, textAlign: 'center' } }, h(Text, { size: 'sm', tone: 'muted' }, ready ? `${Math.round(scale * 100)}%` : '')),
    button('zoom-in', 'view.pdfZoomIn', () => zoom(ZOOM_STEP)),
    button('arrows-minimize', 'view.pdfFitPage', () => setView((v) => ({ ...FITTED, turn: v.turn })), { active: view.scale === null }),
    button('rotate-clockwise', 'view.rotate', () => setView(rotate)));
  const body = h('div', {
    ref: setNode, 'data-testid': 'image-stage',
    onPointerDown: down, onPointerMove: move, onPointerUp: up, onPointerCancel: up, onLostPointerCapture: up,
    style: { flex: 1, position: 'relative', overflow: 'hidden', minHeight: 0, touchAction: 'none', userSelect: 'none', cursor: view.scale === null ? 'zoom-in' : 'grab',
      background: 'repeating-conic-gradient(var(--color-muted) 0% 25%, transparent 0% 50%) 50% / 20px 20px' },
  }, h('img', {
    key: url, src: url, alt: name, draggable: false, 'data-testid': 'drive-image',
    // An SVG may have no size of its own: it then gets a square one.
    onLoad: (e) => setPicture({ w: e.target.naturalWidth || 600, h: e.target.naturalHeight || 600 }),
    style: { position: 'absolute', left: '50%', top: '50%', maxWidth: 'none', width: picture.w || undefined, height: picture.h || undefined, visibility: ready ? 'visible' : 'hidden',
      transform: `translate(-50%, -50%) translate(${view.x}px, ${view.y}px) rotate(${view.turn}deg) scale(${scale})` },
  }));
  return { controls, body };
}

/** An event's place, from the centre of `node`. */
function from(node, e) {
  const r = node.getBoundingClientRect();
  return { x: e.clientX - r.left - r.width / 2, y: e.clientY - r.top - r.height / 2 };
}
