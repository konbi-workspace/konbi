// A small box beside a button, in the look of Bulwark's menus: Escape or a press
// elsewhere closes it.
import { createElement as h, useEffect, useLayoutEffect, useRef, useState } from 'react';
import { Icon } from '@plugin-host/ui';
import { EDGE, placeBeside } from '../lib/place.js';
import { line, mix, plainButton } from './parts.js';

/** `anchor` is the button's element; its place is read once, when the box opens. */
export function Popover({ anchor, onClose, label, width = 220, children }) {
  const box = useRef(null);
  const from = useRef(anchor.getBoundingClientRect());
  const [at, setAt] = useState(null);
  useLayoutEffect(() => {
    const place = () => setAt(placeBeside(from.current, { width: box.current.offsetWidth, height: box.current.offsetHeight }, { width: window.innerWidth, height: window.innerHeight }));
    place();
    if (!window.ResizeObserver) return undefined;
    const observer = new window.ResizeObserver(place);
    observer.observe(box.current);
    return () => observer.disconnect();
  }, []);
  useEffect(() => {
    const outside = (e) => { if (!box.current?.contains(e.target) && !anchor.contains?.(e.target)) onClose(); };
    const key = (e) => { if (e.key === 'Escape') { e.stopPropagation(); onClose(); } };
    document.addEventListener('pointerdown', outside, true);
    document.addEventListener('keydown', key, true);
    return () => { document.removeEventListener('pointerdown', outside, true); document.removeEventListener('keydown', key, true); };
  }, [onClose]);
  return h('div', { ref: box, role: 'dialog', 'aria-label': label, style: { position: 'fixed', zIndex: 20, width, maxWidth: `calc(100vw - ${2 * EDGE}px)`, boxSizing: 'border-box', top: at?.top ?? 0, left: at?.left ?? 0,
    visibility: at ? 'visible' : 'hidden', background: 'var(--color-background)', color: 'var(--color-foreground)', border: line, borderRadius: 8, boxShadow: '0 8px 24px rgb(0 0 0 / 0.18)' } }, children);
}

function Item({ icon, label, danger, onClick }) {
  const [over, setOver] = useState(false);
  return h('button', { type: 'button', role: 'menuitem', onClick, onMouseEnter: () => setOver(true), onMouseLeave: () => setOver(false),
    style: { ...plainButton, display: 'flex', alignItems: 'center', gap: 10, width: '100%', boxSizing: 'border-box', padding: '8px 12px', fontSize: 14,
      color: danger ? 'var(--color-destructive)' : 'inherit', background: over ? mix(danger ? '--color-destructive' : '--color-muted', danger ? 10 : 70) : 'transparent' } },
  h(Icon, { name: icon, size: 'sm' }), label);
}

/** A menu: items [{ icon, label, danger, onClick }]; choosing one closes it. */
export function Menu({ anchor, onClose, label, items }) {
  return h(Popover, { anchor, onClose, label, width: 200 },
    h('div', { role: 'menu', style: { padding: '4px 0' } }, items.map((i) => h(Item, { key: i.label, ...i, onClick: () => { onClose(); i.onClick(); } }))));
}
