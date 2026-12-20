// "New" in Drive's toolbar: one button with a menu (folder, document, whiteboard).
// The UI kit has no menu, so this is a small one: opens below the button, arrow
// keys move, Escape or a click outside closes, focus returns to the button.

import { createElement as h, useEffect, useRef, useState } from 'react';
import { Icon } from '@plugin-host/ui';

const styles = {
  wrap: { position: 'relative', display: 'inline-flex' },
  menu: {
    position: 'absolute', top: 'calc(100% + 4px)', insetInlineEnd: 0, zIndex: 40, minWidth: 210, padding: 4,
    background: 'var(--color-popover, var(--color-background))', color: 'var(--color-popover-foreground, var(--color-foreground))',
    border: '1px solid var(--color-border)', borderRadius: 8, boxShadow: '0 8px 24px rgba(0,0,0,.14)',
  },
  item: {
    display: 'flex', alignItems: 'center', gap: 10, width: '100%', padding: '8px 10px', border: 0, borderRadius: 6,
    background: 'transparent', color: 'inherit', font: 'inherit', fontSize: 14, textAlign: 'start', cursor: 'pointer',
  },
};

/** `trigger({ open, toggle, ref, props })` draws the button; `items`: [{ id, icon, color, label, onSelect }]. */
export function NewMenu({ items, trigger, label }) {
  const [open, setOpen] = useState(false);
  const wrap = useRef(null);
  const refs = useRef([]);
  useEffect(() => {
    if (!open) return undefined;
    refs.current[0]?.focus();
    const away = (e) => { if (!wrap.current?.contains(e.target)) setOpen(false); };
    document.addEventListener('pointerdown', away, true);
    return () => document.removeEventListener('pointerdown', away, true);
  }, [open]);
  const close = () => { setOpen(false); wrap.current?.querySelector('button')?.focus(); };
  const onKey = (e) => {
    const i = refs.current.indexOf(document.activeElement);
    if (e.key === 'Escape') { e.preventDefault(); close(); }
    else if (e.key === 'ArrowDown') { e.preventDefault(); refs.current[(i + 1) % items.length]?.focus(); }
    else if (e.key === 'ArrowUp') { e.preventDefault(); refs.current[(i - 1 + items.length) % items.length]?.focus(); }
    else if (e.key === 'Home') { e.preventDefault(); refs.current[0]?.focus(); }
    else if (e.key === 'End') { e.preventDefault(); refs.current[items.length - 1]?.focus(); }
    else if (e.key === 'Tab') setOpen(false);
  };
  return h('span', { ref: wrap, style: styles.wrap, onKeyDown: open ? onKey : undefined },
    trigger({ open, toggle: () => setOpen((o) => !o) }),
    open ? h('div', { role: 'menu', 'aria-label': label, style: styles.menu },
      items.map((it, i) => h('button', {
        key: it.id, type: 'button', role: 'menuitem', ref: (el) => { refs.current[i] = el; }, style: it.separated ? { ...styles.item, borderTop: '1px solid var(--color-border)', borderRadius: 0, marginTop: 4, paddingTop: 10 } : styles.item,
        onMouseEnter: (e) => { e.currentTarget.style.background = 'color-mix(in srgb, var(--color-muted) 70%, transparent)'; },
        onMouseLeave: (e) => { e.currentTarget.style.background = 'transparent'; },
        onFocus: (e) => { e.currentTarget.style.background = 'color-mix(in srgb, var(--color-muted) 70%, transparent)'; },
        onBlur: (e) => { e.currentTarget.style.background = 'transparent'; },
        onClick: () => { setOpen(false); it.onSelect(); },
      },
      h('span', { style: { display: 'flex', color: it.danger ? 'var(--color-destructive)' : it.color || 'var(--color-muted-foreground)' } }, h(Icon, { name: it.icon, size: 'md' })),
      h('span', { style: it.danger ? { color: 'var(--color-destructive)' } : undefined }, it.label)))) : null);
}
