// The quick switcher (Ctrl K): type a few letters of where to go, or "?" and words to
// find a message. Arrows choose, Enter goes, Escape closes.
import { createElement as h, useEffect, useRef, useState } from 'react';
import { Icon } from '@plugin-host/ui';
import { resultRow, searchRequest } from '../lib/search.js';
import { ranked } from '../lib/switcher.js';
import { line, mix, muted, plainButton } from './parts.js';
import { tr } from '../lib/i18n.js';

const PAUSE_MS = 300;
const FOUND = 8;
const ellipsis = { overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap', minWidth: 0 };
const ICONS = { room: 'hash', dm: 'message', person: 'user', 'page notifications': 'bell', 'page threads': 'messages', 'page settings': 'settings', message: 'search', next: 'arrow-down' };

/** Messages for "?words": null while asking, false when search doesn't answer. */
function useMessages(services, query) {
  const [found, setFound] = useState({ query: null, results: [] });
  const words = query.startsWith('?') ? query.slice(1) : null;
  useEffect(() => {
    if (words === null) return undefined;
    const { request } = searchRequest({ text: words });
    if (!request) return undefined;
    let live = true;
    const timer = setTimeout(() => services.search.searchMessages({ ...request, pageSize: FOUND })
      .then((page) => { if (live) setFound({ query, results: page.results }); })
      .catch(() => { if (live) setFound({ query, results: false }); }), PAUSE_MS);
    return () => { live = false; clearTimeout(timer); };
  }, [query]);
  if (words === null) return undefined;
  if (!searchRequest({ text: words }).request) return [];
  return found.query === query ? found.results : null;
}

/**
 * items: lib/switcher.js `catalogue`. `onChoose(item)` for a place or a person,
 * `onMessage(path)` for a message, `onNext` for the next unread.
 */
export function Switcher({ services, items, narrow, names, onChoose, onMessage, onNext, onClose }) {
  const [query, setQuery] = useState('');
  const [at, setAt] = useState(0);
  const [, setLoaded] = useState(false);
  const input = useRef(null);
  const list = useRef(null);
  const before = useRef(document.activeElement);
  useEffect(() => { input.current?.focus(); services.recents.ready.then(() => setLoaded(true)); return () => before.current?.focus?.(); }, []);
  const messages = useMessages(services, query);

  const sections = messages === undefined
    ? [...ranked(items, query, services.recents.all()), query ? null : { label: tr('Actions'), items: [{ id: 'next', kind: 'next', label: tr('Next unread'), detail: tr('Alt Shift ↓') }] }].filter(Boolean)
    : messages?.length ? [{ label: tr('Messages'), items: messages.map((m) => { const row = resultRow(m, (id) => names.get(id)); return { id: row.id, kind: 'message', label: row.text, detail: [row.actor?.displayName, row.room].filter(Boolean).join(' · '), path: row.path }; }) }] : [];
  const flat = sections.flatMap((s) => s.items);
  const chosen = Math.min(at, flat.length - 1);
  useEffect(() => { list.current?.querySelector('[aria-selected=true]')?.scrollIntoView({ block: 'nearest' }); }, [chosen, query]);

  const choose = (item) => {
    onClose();
    if (item.kind === 'next') onNext();
    else if (item.kind === 'message') onMessage(item.path);
    else onChoose(item);
  };
  const key = (e) => {
    if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); onClose(); }
    else if (e.key === 'ArrowDown' || e.key === 'ArrowUp') { e.preventDefault(); if (flat.length) setAt((chosen + (e.key === 'ArrowDown' ? 1 : flat.length - 1)) % flat.length); }
    else if (e.key === 'Enter') { e.preventDefault(); if (flat[chosen]) choose(flat[chosen]); }
    else if (e.key === 'Tab') e.preventDefault();         // the field keeps the keys
  };

  let n = -1;
  const empty = messages === null ? tr('Searching…') : messages === false ? tr('Search isn’t available.')
    : query.startsWith('?') && !query.slice(1).trim() ? tr('Type words to find in messages.') : tr('Nothing by that name.');
  return h('div', { onPointerDown: (e) => { if (e.target === e.currentTarget) onClose(); }, style: { position: 'fixed', inset: 0, zIndex: 40, display: 'flex', justifyContent: 'center', alignItems: narrow ? 'stretch' : 'flex-start', paddingTop: narrow ? 0 : '12vh', background: 'rgb(0 0 0 / 0.4)' } },
    h('div', { role: 'dialog', 'aria-modal': true, 'aria-label': tr('Quick switcher'), onKeyDown: key, style: { display: 'flex', flexDirection: 'column', width: narrow ? '100%' : 520, maxHeight: narrow ? '100%' : '64vh', background: 'var(--color-background)', color: 'var(--color-foreground)', border: narrow ? 0 : line, borderRadius: narrow ? 0 : 12, boxShadow: '0 16px 48px rgb(0 0 0 / 0.3)', overflow: 'hidden' } },
      h('div', { style: { display: 'flex', alignItems: 'center', gap: 10, padding: '0 14px', height: 52, flex: 'none', borderBottom: line } },
        narrow ? h('button', { type: 'button', 'aria-label': tr('Close'), onClick: onClose, style: { ...plainButton, display: 'flex' } }, h(Icon, { name: 'arrow-left' })) : h('span', { style: { display: 'flex', color: muted } }, h(Icon, { name: 'search', size: 'sm' })),
        h('input', { ref: input, value: query, onChange: (e) => { setQuery(e.target.value); setAt(0); }, placeholder: tr('Go to… (# rooms, ? messages)'), 'aria-label': tr('Go to a room, a person or a message'), role: 'combobox', 'aria-expanded': true, 'aria-controls': 'switcher-list',
          'aria-activedescendant': flat[chosen] ? `switch-${chosen}` : undefined, style: { flex: 1, minWidth: 0, border: 0, outline: 'none', background: 'transparent', color: 'inherit', font: 'inherit', fontSize: 15 } })),
      h('div', { ref: list, id: 'switcher-list', role: 'listbox', 'aria-label': tr('Results'), style: { overflowY: 'auto', padding: '4px 0' } },
        flat.length ? sections.map((s) => h('div', { key: s.label, role: 'group', 'aria-label': s.label },
          h('div', { style: { padding: '8px 14px 2px', fontSize: 12, fontWeight: 600, color: muted } }, s.label),
          s.items.map((item) => {
            n += 1;
            const i = n;
            return h('div', { key: item.id, id: `switch-${i}`, role: 'option', 'aria-selected': i === chosen, onMouseMove: () => setAt(i), onClick: () => choose(item),
              style: { display: 'flex', alignItems: 'center', gap: 10, padding: '7px 14px', cursor: 'pointer', background: i === chosen ? mix('--color-primary', 12) : 'transparent' } },
            h('span', { style: { display: 'flex', color: muted } }, h(Icon, { name: ICONS[item.id] ?? ICONS[item.kind] ?? 'hash', size: 'sm' })),
            h('span', { style: { ...ellipsis, flex: '0 1 auto', fontSize: 14 } }, item.label),
            h('span', { style: { ...ellipsis, flex: 1, fontSize: 12, color: muted, textAlign: 'end' } }, item.kind === 'person' ? tr('Write a message') : item.detail));
          })))
          : h('p', { role: 'status', style: { margin: 0, padding: '14px', fontSize: 13, color: muted } }, empty))));
}
