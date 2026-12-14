// The app's frame, laid out like Bulwark's other apps: a left menu (all the news, the categories,
// the sources at the foot), the list under its header and, beside it, the article read. On
// phones the menu covers the page while open, and the article takes the list's place.
import { ShellBar } from '../lib/shell-header.js';
import { createElement as h, useEffect, useState } from 'react';
import { Icon, Input, ToolbarButton } from '@plugin-host/ui';
import { LanguageSelect } from './language.js';
import { HEADER, line, muted, plain } from './common.js';

const WIDTH = 256;
// Icon colours like Mail's sidebar (theme chart tokens at 80%), as the other apps do.
const tint = (token) => `color-mix(in srgb, var(${token}) 80%, transparent)`;

export function useNarrow(media = '(max-width: 760px)') {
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

function NavRow({ icon, color, label, count, active, onClick, testid }) {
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
  icon ? h('span', { style: { display: 'flex', width: 16, color: active ? 'var(--color-primary)' : color } }, h(Icon, { name: icon, size: 'md' })) : null,
  h('span', { style: { flex: 1, minWidth: 0, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' } }, label),
  count ? h('span', { style: { fontSize: 12, color: 'var(--color-muted-foreground)', fontVariantNumeric: 'tabular-nums' } }, count) : null);
}

// The categories stay folded (or not) while the page moves around, and are kept with the
// account (synced between devices) so a reload or another device finds them as left.
const TAGS_FOLDED = 'tagsFolded';
let foldedTags = false;
let recalled = null;

function Sidebar({ api, language, onLanguage, narrow, view, tag, tags, total, onPick, onSources, onAddTag, onClose }) {
  const t = api.i18n.t;
  const [naming, setNaming] = useState(null);
  const [folded, setFolded] = useState(() => foldedTags);
  useEffect(() => {
    recalled ??= Promise.resolve(api.storage?.get(TAGS_FOLDED)).then((v) => v === true, () => false);
    let live = true;
    void recalled.then((v) => { if (live) { foldedTags = v; setFolded(v); } });
    return () => { live = false; };
  }, [api]);
  const keepFolded = (v) => {
    foldedTags = v; recalled = Promise.resolve(v); setFolded(v);
    void Promise.resolve(api.storage?.set(TAGS_FOLDED, v, { sync: true })).catch(() => {});
  };
  const fold = () => keepFolded(!folded);
  const submit = (e) => {
    e.preventDefault();
    const name = naming?.trim();
    setNaming(null);
    if (name) onAddTag(name);
  };
  const news = view === 'news';
  return h('nav', {
    'aria-label': t('nav.menu'),
    style: {
      display: 'flex', flexDirection: 'column', height: '100%', minWidth: 0, borderInlineEnd: line,
      background: 'var(--color-secondary, var(--color-background))',
      ...(narrow ? { position: 'fixed', inset: 0, zIndex: 20, width: '100%' } : { width: WIDTH, flex: `0 0 ${WIDTH}px` }),
    },
  },
  h(ShellBar, { on: narrow, title: t('page.title'), lead: 'back', onBack: onClose, bar: 'div', barProps: { style: HEADER } },
    narrow ? h(ToolbarButton, { icon: 'x', label: t('common.close'), compact: true, onClick: onClose }) : null,
    h('span', { style: { flex: 1 } }, t('page.title'))),
  h('div', { style: { flex: 1, overflowY: 'auto', overflowX: 'hidden', padding: '6px 0' } },
    h(NavRow, { icon: 'inbox', color: tint('--color-chart-1'), label: t('tags.all'), count: total, active: news && tag === null, testid: 'nav-all', onClick: () => onPick(null) }),
    h('div', { style: { display: 'flex', alignItems: 'center', gap: 4, padding: '12px 8px 4px 14px', fontSize: 12, color: 'var(--color-muted-foreground)' } },
      h('button', { type: 'button', 'data-testid': 'fold-tags', 'aria-expanded': !folded, onClick: fold,
        style: { ...plain, flex: 1, display: 'flex', alignItems: 'center', gap: 6, color: 'var(--color-foreground)', fontSize: 14, fontWeight: 600 } },   // as Mail's section headings (lip, 2026-12-14)
        h('span', { style: { display: 'inline-flex', color: 'var(--color-muted-foreground)' } }, h(Icon, { name: folded ? 'chevron-right' : 'chevron-down', size: 'xs' })),
        t('tags.title')),   // section headings are words only (lip, 2026-12-14)
      h(ToolbarButton, { icon: 'plus', label: t('tags.add'), compact: true, onClick: () => { if (folded) keepFolded(false); setNaming(''); } })),
    naming === null || folded ? null : h('form', { onSubmit: submit, style: { padding: '0 12px 6px 14px' } },
      h(Input, {
        autoFocus: true, value: naming, maxLength: 40, placeholder: t('tags.new'), 'aria-label': t('tags.new'),
        onChange: (e) => setNaming(e.target.value), onKeyDown: (e) => { if (e.key === 'Escape') setNaming(null); },
      }),
      h('p', { style: { ...muted, margin: '6px 0 0' } }, t('tags.privacy'))),
    folded ? null : tags.filter((x) => x.count > 0 || x.name === tag).map((x) => h(NavRow, {
      key: x.name, label: x.name, count: x.count,
      active: news && tag === x.name, testid: 'nav-tag', onClick: () => onPick(x.name),
    }))),
  h('div', { style: { flex: 'none', borderTop: line, padding: '6px 0' } },
    h(NavRow, { icon: 'rss', color: 'var(--color-muted-foreground)', label: t('view.sources'), active: view === 'sources', testid: 'nav-sources', onClick: onSources }),
    language ? h('div', { 'data-testid': 'language', style: { ...muted, padding: '6px 12px 6px 14px' } },
      h('span', { style: { display: 'block', marginBottom: 4 } }, t('language.title')),
      h(LanguageSelect, { api, value: language, onChange: onLanguage })) : null));
}

const LIST_WIDTH = 384;

/** `pane`: what is beside the list, or null for a view without one. `reading`: it holds an
 * article, which on a narrow screen then hides the list. */
export function Shell({ api, language, onLanguage, view, tag, tags, total, onPick, onSources, onAddTag, pane, reading, single, actions, children }) {
  const t = api.i18n.t;
  const narrow = useNarrow();
  const [menu, setMenu] = useState(false);
  const then = (work) => (...args) => { setMenu(false); work(...args); };
  const title = view === 'news' ? tag ?? t('tags.all') : t(`view.${view}`);
  const split = pane !== null;
  const column = { display: 'flex', flexDirection: 'column', minWidth: 0, height: '100%' };
  return h('div', { style: { display: 'flex', flex: 1, height: '100%', minHeight: 0, color: 'var(--color-foreground)', background: 'var(--color-background)' } },
    !narrow || menu ? h(Sidebar, { api, language, onLanguage, narrow, view, tag, tags, total, onPick: then(onPick), onSources: then(onSources), onAddTag: then(onAddTag), onClose: () => setMenu(false) }) : null,
    h('main', { style: { ...column, ...(split && !single ? { flex: `0 0 ${LIST_WIDTH}px`, width: LIST_WIDTH, borderInlineEnd: line } : { flex: 1 }), ...(split && single && reading ? { display: 'none' } : {}) } },
      h(ShellBar, { on: narrow, title, lead: 'menu', onMenu: () => setMenu(true), actions, bar: 'header', barProps: { style: HEADER } },
        narrow ? h(ToolbarButton, { icon: 'menu-2', label: t('nav.menu'), compact: true, onClick: () => setMenu(true) }) : null,
        h('h1', { 'data-testid': 'title', style: { margin: 0, fontSize: 15, fontWeight: 600, minWidth: 0, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap', flex: 1 } }, title),
        actions),
      h('div', { style: { flex: 1, minHeight: 0, overflowY: 'auto' } },
        h('div', { style: { display: 'flex', flexDirection: 'column', gap: 12, padding: split ? '12px 12px 24px' : 16, ...(split ? {} : { maxWidth: 920, margin: '0 auto' }) } }, children))),
    split && (!single || reading) ? h('section', { 'data-testid': 'pane', 'data-pane': 'reader', className: 'bg-background', style: { ...column, flex: 1 } }, pane) : null);
}
