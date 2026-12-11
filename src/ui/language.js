// The reading language, at the foot of the menu. A list of its own: the browser's list of
// choices can show no picture, so no flag.
import { createElement as h, useEffect, useRef, useState } from 'react';
import { Icon } from '@plugin-host/ui';
import { Flag } from './flags.js';
import { line, plain } from './common.js';

// Languages are named in themselves.
const NAMES = [['en', 'English'], ['fr', 'Français'], ['de', 'Deutsch'], ['ja', '日本語']];

const row = { ...plain, display: 'flex', alignItems: 'center', gap: 4, width: '100%', boxSizing: 'border-box', fontSize: 14, color: 'var(--color-foreground)' };

export function LanguageSelect({ api, value, onChange }) {
  const t = api.i18n.t;
  const [open, setOpen] = useState(false);
  const button = useRef(null);
  const list = useRef(null);
  const own = String(api.i18n.locale ?? '').split('-')[0];
  const options = [
    { value: 'auto', label: t('language.auto'), flag: own },      // the webmail's language
    ...NAMES.map(([code, label]) => ({ value: code, label, flag: code })),
    { value: 'original', label: t('language.original') },
  ];
  const current = options.find((o) => o.value === value) ?? options[0];
  const mark = (o) => h('span', { style: { display: 'inline-flex', width: 20, flex: 'none' } }, h(Flag, { lang: o.flag, locale: api.i18n.locale }));

  useEffect(() => { if (open) list.current?.querySelector('[aria-selected=true]')?.focus(); }, [open]);

  const close = () => { setOpen(false); button.current?.focus(); };
  // The keys stay here: the page's own shortcuts must not hear them.
  const keys = (e) => {
    if (!open) return;
    e.stopPropagation();
    const items = [...list.current.querySelectorAll('[role=option]')];
    const at = items.indexOf(e.target);
    if (e.key === 'Escape') { e.preventDefault(); close(); }
    else if (e.key === 'ArrowDown' || e.key === 'ArrowUp') { e.preventDefault(); items[(at + (e.key === 'ArrowDown' ? 1 : -1) + items.length) % items.length].focus(); }
  };

  return h('div', {
    style: { position: 'relative' }, onKeyDown: keys,
    onBlur: (e) => { if (!e.currentTarget.contains(e.relatedTarget)) setOpen(false); },
  },
  open ? h('div', {
    ref: list, role: 'listbox', 'aria-label': t('language.title'),
    style: { position: 'absolute', bottom: '100%', insetInline: 0, marginBottom: 4, padding: 4, zIndex: 10, border: line, borderRadius: 8, background: 'var(--color-background)', boxShadow: '0 8px 24px rgba(0, 0, 0, 0.18)' },
  }, options.map((o) => h('button', {
    key: o.value, type: 'button', role: 'option', 'aria-selected': o.value === current.value, 'data-value': o.value,
    style: { ...row, padding: '6px 8px', borderRadius: 6, background: o.value === current.value ? 'color-mix(in srgb, var(--color-primary) 12%, transparent)' : 'transparent' },
    onClick: () => { close(); if (o.value !== current.value) onChange(o.value); },
  }, mark(o), o.label))) : null,
  h('button', {
    ref: button, type: 'button', 'aria-haspopup': 'listbox', 'aria-expanded': open, 'aria-label': `${t('language.title')}: ${current.label}`,
    style: { ...row, padding: '7px 10px', border: line, borderRadius: 8, background: 'var(--color-muted)' },
    // Safari gives a clicked button no focus, which the closing on leaving needs.
    onClick: (e) => { e.currentTarget.focus(); setOpen(!open); },
  }, mark(current), h('span', { style: { flex: 1 } }, current.label), h(Icon, { name: 'chevron-down', size: 'sm' })));
}
