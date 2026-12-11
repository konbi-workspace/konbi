// What the administration's lists and panels share.
import { createElement as h, useEffect, useState } from 'react';
import { Button, Field, Input, SearchInput, Tabs } from '@plugin-host/ui';
import { why } from '../lib/admin.js';
import { getApi } from '../lib/host.js';
import { isPerson } from '../lib/suggest.js';
import { timeLabel } from '../lib/timeline.js';
import { useWho } from './room.js';
import { Face, line, muted } from './parts.js';
import { appLocale, tr } from '../lib/i18n.js';

const SEARCH_MS = 250;
const MOST_FOUND = 8;

export const failed = (text, error) => getApi().toast.error(why(text, error));

export const body = (...children) => h('div', { style: { padding: '16px 14px 28px', display: 'flex', flexDirection: 'column', gap: 22 } }, children);
export const note = (text) => h('p', { style: { margin: 0, fontSize: 12, color: muted } }, text);
export const problemLine = (text) => (text ? h('p', { role: 'alert', style: { margin: 0, fontSize: 13, color: 'var(--color-destructive)' } }, text) : null);
export const fields = { display: 'flex', flexDirection: 'column', gap: 14 };
export const clip = { overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' };

export const when = (iso) => (iso ? `${new Date(iso).toLocaleDateString(appLocale(), { dateStyle: 'medium' })}, ${timeLabel(new Date(iso))}` : '');

export const copy = (text) => Promise.resolve(window.navigator.clipboard?.writeText(text) ?? Promise.reject(new Error('no clipboard')))
  .then(() => getApi().toast.success(tr('Copied.'))).catch(() => getApi().toast.error(tr('It couldn’t be copied: select and copy it.')));

/** A key or address that is shown now and never again. */
export const Secret = ({ label, value, hint }) => h('div', { 'data-testid': 'secret', style: { display: 'flex', flexDirection: 'column', gap: 8, padding: 12, border: line, borderRadius: 8 } },
  h(Field, { label, hint }, h(Input, { value, readOnly: true, 'aria-label': label, onFocus: (e) => e.target.select() })),
  h('div', null, h(Button, { size: 'sm', variant: 'secondary', icon: 'copy', onClick: () => copy(value) }, tr('Copy'))));

/** A list's row of controls, staying above it. */
export const bar = (...children) => h('div', { style: { position: 'sticky', top: 0, zIndex: 1, display: 'flex', flexWrap: 'wrap', alignItems: 'center', gap: 10, padding: '10px 16px', borderBottom: line, background: 'var(--color-background)' } }, children);
export const barText = (text) => h('span', { key: 'text', style: { flex: 1, minWidth: 0, fontSize: 13, color: muted } }, text);

/** A panel's tabs, when it has more than one. */
export const panelTabs = (label, tabs, value, onChange) => (tabs.length > 1
  ? h('div', { style: { flex: 'none', padding: '0 8px' } }, h(Tabs, { label, value, tabs, onChange })) : null);

/** `read()` for `key`, and again after each `reload()`: { value } (undefined while
 * reading) or { error }. */
export function useRead(read, key) {
  const [state, setState] = useState({ key: null });
  const [again, setAgain] = useState(0);
  useEffect(() => {
    let live = true;
    read().then((value) => { if (live) setState({ key, value }); }).catch((error) => { if (live) setState({ key, error }); });
    return () => { live = false; };
  }, [key, again]);
  return { ...(state.key === key ? state : {}), reload: () => setAgain((n) => n + 1) };
}

/** A form's fields, and one save at a time. */
export function useDraft(saved) {
  const [draft, setDraft] = useState(saved);
  const [busy, setBusy] = useState(false);
  const set = (field) => (value) => setDraft((d) => ({ ...d, [field]: value?.target ? value.target.value : value }));
  const run = (work, wrong) => {
    setBusy(true);
    return work().catch((error) => failed(wrong, error)).finally(() => setBusy(false));
  };
  return { draft, set, busy, run };
}

/** A person with their face and login, and what can be done with them. */
export function Person({ person, children }) {
  return h('div', { 'data-member': person.login, style: { display: 'flex', alignItems: 'center', gap: 10, padding: '5px 0' } },
    h(Face, { person, size: 'sm' }),
    h('span', { style: { flex: 1, minWidth: 0 } },
      h('span', { style: { display: 'block', fontSize: 14, ...clip } }, person.name),
      h('span', { style: { display: 'block', fontSize: 12, color: muted, ...clip } }, `@${person.login}`)),
    children);
}

/**
 * Someone found by name, to act on: `label` names the field, `button` the action.
 * People whose id is in `except` are left out; `bots`: bots are offered too.
 */
export function Finder({ server, services, label, button, except, bots, busy, onPick }) {
  const who = useWho(server, services);
  const [query, setQuery] = useState('');
  const [found, setFound] = useState(null);
  useEffect(() => {
    if (!query.trim()) { setFound(null); return undefined; }
    let live = true;
    const timer = setTimeout(() => services.directory.listUsers(query.trim(), 30)
      .then((r) => { if (live) setFound(r.members.filter((m) => isPerson(m) && (bots || !(m.bot || m.isBot)))); }).catch(() => { if (live) setFound(false); }), SEARCH_MS);
    return () => { live = false; clearTimeout(timer); };
  }, [query]);
  const others = (found || []).filter((m) => !except?.has(m.id)).slice(0, MOST_FOUND);
  return h('div', null,
    h(SearchInput, { value: query, onChange: setQuery, placeholder: `${label}…`, label, className: 'w-full' }),
    found === false ? problemLine(tr('People couldn’t be searched.')) : null,
    query.trim() && found ? h('div', { 'data-testid': 'found', style: { borderBottom: line, padding: '4px 0' } },
      others.length ? others.map((m) => h(Person, { key: m.id, person: who(m.id, m) },
        h(Button, { size: 'sm', variant: 'secondary', busy: busy === m.id, disabled: !!busy, onClick: () => Promise.resolve(onPick(m)).then((done) => { if (done !== false) setQuery(''); }) }, button))) : note(tr('Nobody else by that name.'))) : null);
}
