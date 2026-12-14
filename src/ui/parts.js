// Small shared pieces: menu rows, view header, the "New" menu, copying, secrets.
import { createElement as h, useEffect, useRef, useState } from 'react';
import { Icon, Text, ToolbarButton } from '@plugin-host/ui';

export const ITEM_ICONS = { 1: 'key', 2: 'file-text', 3: 'credit-card', 4: 'user' };
export const NARROW = '(max-width: 760px)';
export const MASK = '••••••••••';

// Icon colours like Mail's sidebar (theme chart tokens at 80%), as the other apps do.
export const tint = (token) => `color-mix(in srgb, var(${token}) 80%, transparent)`;

export const inputStyle = {
  width: '100%', boxSizing: 'border-box', padding: '7px 10px', borderRadius: 8, border: '1px solid var(--color-border)',
  background: 'var(--color-background)', color: 'inherit', font: 'inherit', fontSize: 14,
};

export function useNarrow(media = NARROW) {
  const query = typeof window !== 'undefined' && typeof window.matchMedia === 'function' ? window.matchMedia(media) : null;
  const [narrow, setNarrow] = useState(() => query?.matches ?? false);
  useEffect(() => {
    if (!query) return undefined;
    const on = () => setNarrow(query.matches);
    query.addEventListener?.('change', on);
    return () => query.removeEventListener?.('change', on);
  }, []);
  return narrow;
}

export function NavRow({ icon, label, count, active, color, onClick, testid }) {
  return h('button', {
    type: 'button', onClick, 'aria-current': active ? 'page' : undefined, 'data-testid': testid,
    style: {
      display: 'flex', alignItems: 'center', gap: 10, width: '100%', minWidth: 0, boxSizing: 'border-box', border: 0, cursor: 'pointer',
      textAlign: 'start', padding: '7px 12px 7px 14px', font: 'inherit', fontSize: 14, fontWeight: active ? 500 : 400,
      color: active ? 'var(--color-primary)' : 'var(--color-foreground)',
      background: active ? 'color-mix(in srgb, var(--color-primary) 12%, transparent)' : 'transparent',
    },
    onMouseEnter: (e) => { if (!active) e.currentTarget.style.background = 'color-mix(in srgb, var(--color-muted) 60%, transparent)'; },
    onMouseLeave: (e) => { if (!active) e.currentTarget.style.background = 'transparent'; },
  },
  icon ? h('span', { style: { display: 'flex', width: 16, color: active ? 'var(--color-primary)' : color || 'var(--color-muted-foreground)' } }, h(Icon, { name: icon, size: 'md' })) : null,
  h('span', { style: { flex: 1, minWidth: 0, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' } }, label),
  count ? h('span', { style: { fontSize: 12, color: 'var(--color-muted-foreground)', fontVariantNumeric: 'tabular-nums' } }, count) : null);
}

export const SectionLabel = ({ children, action }) => h('div', {
  style: { display: 'flex', alignItems: 'center', gap: 4, padding: '12px 8px 4px 14px', fontSize: 12, color: 'var(--color-muted-foreground)' },
}, h('span', { style: { flex: 1 } }, children), action || null);

export const Rule = () => h('div', { style: { height: 1, background: 'var(--color-border)', margin: '8px 14px' } });

/** A button opening a short list: items { id, label, icon, onSelect }. */
export function Menu({ icon, label, items, testid, compact = true }) {
  const [open, setOpen] = useState(false);
  const ref = useRef(null);
  useEffect(() => {
    if (!open) return undefined;
    const close = (e) => { if (e.type === 'keydown' ? e.key === 'Escape' : !ref.current?.contains(e.target)) setOpen(false); };
    document.addEventListener('mousedown', close);
    document.addEventListener('keydown', close);
    return () => { document.removeEventListener('mousedown', close); document.removeEventListener('keydown', close); };
  }, [open]);
  return h('div', { ref, style: { position: 'relative', flex: 'none' }, 'data-testid': testid },
    h(ToolbarButton, { icon, label, compact, active: open, onClick: () => setOpen((v) => !v) }),
    open ? h('div', {
      role: 'menu', style: {
        position: 'absolute', insetInlineEnd: 0, top: '100%', marginTop: 4, zIndex: 30, minWidth: 180, padding: 4, borderRadius: 8,
        background: 'var(--color-background)', border: '1px solid var(--color-border)', boxShadow: '0 8px 24px rgba(0,0,0,.18)',
      },
    }, items.map((it) => h('button', {
      key: it.id, type: 'button', role: 'menuitem', 'data-testid': `menu-${it.id}`,
      onClick: () => { setOpen(false); it.onSelect(); },
      style: { display: 'flex', alignItems: 'center', gap: 10, width: '100%', border: 0, background: 'none', borderRadius: 6, padding: '7px 10px', cursor: 'pointer', font: 'inherit', fontSize: 14, fontWeight: 400, color: 'inherit', textAlign: 'start', whiteSpace: 'nowrap' },
      onMouseEnter: (e) => { e.currentTarget.style.background = 'var(--color-muted)'; },
      onMouseLeave: (e) => { e.currentTarget.style.background = 'none'; },
    }, it.icon ? h(Icon, { name: it.icon }) : null, it.label))) : null);
}

/** How long a copied secret stays on the clipboard, where the browser lets us replace it. */
export const CLEAR_AFTER = 30000;
let clearing = null;

export async function copy(api, value, { secret = false } = {}) {
  try {
    await navigator.clipboard.writeText(value);
  } catch {
    api.toast.error(api.i18n.t('copy.failed'));
    return;
  }
  clearTimeout(clearing);
  // The clipboard can't be read back, so this replaces whatever is there by then.
  if (secret) clearing = setTimeout(() => { navigator.clipboard.writeText('').catch(() => {}); }, CLEAR_AFTER);
  api.toast.success(api.i18n.t(secret ? 'copy.secret' : 'copy.done'));
}

/** A password's characters, digits and symbols told apart. */
export function Coloured({ value }) {
  return h('span', { style: { fontFamily: 'var(--font-mono, monospace)', wordBreak: 'break-all' } },
    [...value].map((c, i) => h('span', {
      key: i, style: /\d/.test(c) ? { color: 'var(--color-primary)' } : /[^\p{L}]/u.test(c) ? { color: 'var(--color-warning)' } : undefined,
    }, c)));
}

/** A file's size in the person's language. */
export function size(api, bytes) {
  const [value, unit] = bytes < 1024 ? [bytes, 'byte'] : bytes < 1024 * 1024 ? [bytes / 1024, 'kilobyte'] : [bytes / (1024 * 1024), 'megabyte'];
  return new Intl.NumberFormat(api.i18n.getLocale?.(), { style: 'unit', unit, maximumFractionDigits: unit === 'byte' ? 0 : 1 }).format(value);
}
