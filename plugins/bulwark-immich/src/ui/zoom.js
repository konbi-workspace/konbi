// A picture that can be looked at closely: pinch or double-tap on a phone, wheel or double-click
// on a computer, the viewer's buttons and the + - 0 keys; drag to move once it is larger.
import { createElement as h, useEffect, useRef } from 'react';

export const MAX_ZOOM = 6;
export const NO_ZOOM = { scale: 1, x: 0, y: 0 };

/** `view` brought to `scale`, the point (px, py), counted from the centre, staying under the finger.
 *  `size` is the picture's at scale 1: it cannot be dragged past its own edges. */
export function zoomAt(view, scale, px, py, size = { w: 0, h: 0 }) {
  const next = Math.min(MAX_ZOOM, Math.max(1, scale));
  if (next === 1) return NO_ZOOM;
  const k = next / view.scale;
  return clamp({ scale: next, x: px - (px - view.x) * k, y: py - (py - view.y) * k }, size);
}

export function clamp(view, size) {
  const mx = (size.w * (view.scale - 1)) / 2, my = (size.h * (view.scale - 1)) / 2;
  return { scale: view.scale, x: Math.min(mx, Math.max(-mx, view.x)), y: Math.min(my, Math.max(-my, view.y)) };
}

export function ZoomImage({ src, alt, view, onView }) {
  const img = useRef(null);
  const now = useRef(view); now.current = view;
  const fingers = useRef(new Map());
  const lastTap = useRef({ at: 0, x: 0, y: 0 });
  const size = () => ({ w: img.current?.offsetWidth || 0, h: img.current?.offsetHeight || 0 });
  const set = (v) => { now.current = v; onView(v); };
  // The point under the pointer, from the picture's centre where it lies at scale 1.
  const point = (e) => {
    const r = img.current.getBoundingClientRect();
    return { x: e.clientX - (r.left + r.width / 2 - now.current.x), y: e.clientY - (r.top + r.height / 2 - now.current.y) };
  };
  const toggle = (p) => set(now.current.scale > 1 ? NO_ZOOM : zoomAt(now.current, 2.5, p.x, p.y, size()));

  // Not React's onWheel: it cannot stop the page from scrolling.
  useEffect(() => {
    const el = img.current;
    if (!el) return undefined;
    const wheel = (e) => {
      e.preventDefault();
      const p = point(e);
      set(zoomAt(now.current, now.current.scale * Math.exp(-e.deltaY * 0.002), p.x, p.y, size()));
    };
    el.addEventListener('wheel', wheel, { passive: false });
    return () => el.removeEventListener('wheel', wheel);
  }, []);

  const down = (e) => {
    e.currentTarget.setPointerCapture?.(e.pointerId);
    fingers.current.set(e.pointerId, { x: e.clientX, y: e.clientY });
    if (fingers.current.size !== 1) return;
    const t = lastTap.current;
    if (e.timeStamp - t.at < 300 && Math.hypot(e.clientX - t.x, e.clientY - t.y) < 30) { toggle(point(e)); lastTap.current = { at: 0, x: 0, y: 0 }; }
    else lastTap.current = { at: e.timeStamp, x: e.clientX, y: e.clientY };
  };
  const move = (e) => {
    const was = fingers.current.get(e.pointerId);
    if (!was) return;
    const before = [...fingers.current.values()];
    fingers.current.set(e.pointerId, { x: e.clientX, y: e.clientY });
    const after = [...fingers.current.values()];
    const v = now.current;
    if (after.length === 1) {
      if (v.scale > 1) set(clamp({ scale: v.scale, x: v.x + e.clientX - was.x, y: v.y + e.clientY - was.y }, size()));
      return;
    }
    const gap = (f) => Math.hypot(f[0].x - f[1].x, f[0].y - f[1].y);
    const p = point({ clientX: (after[0].x + after[1].x) / 2, clientY: (after[0].y + after[1].y) / 2 });
    set(zoomAt(v, v.scale * (gap(after) / (gap(before) || 1)), p.x, p.y, size()));
  };
  const up = (e) => { fingers.current.delete(e.pointerId); };

  return h('img', {
    ref: img, src, alt, draggable: false, 'data-testid': 'photo-full', 'data-zoom': view.scale.toFixed(2),
    onPointerDown: down, onPointerMove: move, onPointerUp: up, onPointerCancel: up,
    style: { maxWidth: '92%', maxHeight: '84%', objectFit: 'contain', touchAction: 'none', userSelect: 'none',
      transform: `translate(${view.x}px, ${view.y}px) scale(${view.scale})`, cursor: view.scale > 1 ? 'grab' : 'zoom-in' },
  });
}
