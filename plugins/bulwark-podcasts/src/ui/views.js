// The views' contents: episodes, shows, the directory and the address form.
import { createElement as h, useEffect, useRef, useState } from 'react';
import { Button, EmptyState, Input, Loading } from '@plugin-host/ui';
import * as player from '../lib/player.js';
import { Cover, Round, line, muted, plain } from './bits.js';

const forPlayer = (x) => ({ id: x.id, title: x.title, show: x.show, showTitle: x.showTitle, pos: x.pos, done: x.done, duration: x.duration });

export function Episodes({ api, client, list, state, empty, onMark }) {
  const t = api.i18n.t;
  const date = new Intl.DateTimeFormat(api.i18n.locale || undefined, { dateStyle: 'medium' });
  if (!list.length) return empty;
  return h('div', null, list.map((e) => {
    const now = state.episode?.id === e.id;
    return h('div', { key: e.id, 'data-testid': 'episode', style: { display: 'flex', alignItems: 'center', gap: 12, padding: '10px 0', borderBottom: line } },
      h(Cover, { client, id: e.show, name: e.showTitle, size: 56 }),
      h('div', { style: { flex: 1, minWidth: 0 } },
        h('div', { style: { fontWeight: e.done ? 400 : 600, opacity: e.done ? 0.65 : 1, overflowWrap: 'anywhere' } }, e.title),
        h('div', { style: muted }, [e.showTitle, e.at ? date.format(new Date(e.at * 1000)) : null, e.duration >= 60 ? t('ep.minutes', { count: Math.round(e.duration / 60) }) : null,
          e.done ? t('ep.heard') : e.pos ? t('ep.resume', { min: Math.max(1, Math.round(e.pos / 60)) }) : null].filter(Boolean).join(' · '))),
      h(Round, { icon: e.done ? 'again' : 'check', label: t(e.done ? 'ep.unmark' : 'ep.mark', { title: e.title }), size: 36, onClick: () => onMark(e, !e.done) }),
      h(Round, { icon: now && state.playing ? 'pause' : 'play', label: t('ep.play', { title: e.title }), onClick: () => void player.play(forPlayer(e), list.map(forPlayer)) }));
  }));
}

export function Shows({ api, client, shows, onShow }) {
  if (!shows.length) return h(EmptyState, { icon: 'headphones', title: api.i18n.t('empty.shows') });
  return h('div', null, shows.map((s) => h('button', { key: s.id, type: 'button', 'data-testid': 'show-row', onClick: () => onShow(s.id), style: { ...plain, display: 'flex', alignItems: 'center', gap: 12, width: '100%', padding: '10px 0', borderBottom: line } },
    h(Cover, { client, id: s.id, name: s.title, size: 56 }),
    h('span', { style: { flex: 1, minWidth: 0, fontWeight: 600 } }, s.title),
    s.unplayed ? h('span', { style: muted }, s.unplayed) : null)));
}

/** The app's own directory: categories, a search, and one press to follow. */
export function Directory({ api, client, cat, onCat, onFollow }) {
  const t = api.i18n.t;
  const [typed, setTyped] = useState('');
  const [q, setQ] = useState('');
  const [data, setData] = useState(null);
  const [failed, setFailed] = useState(false);
  const [followed, setFollowed] = useState(() => new Set());
  const asked = useRef(0);
  const first = data?.categories?.[0]?.name ?? null;
  const shownCat = q ? null : cat ?? first;
  useEffect(() => {
    const mine = ++asked.current;
    client.directory(shownCat, q).then((d) => { if (mine === asked.current) { setData(d); setFailed(false); } }, () => { if (mine === asked.current) setFailed(true); });
  }, [client, shownCat, q]);
  const follow = async (item) => { if (await onFollow(item.url)) setFollowed((s) => new Set(s).add(item.url)); };
  const card = (item) => h('div', { key: item.id, 'data-testid': 'directory-item', style: { display: 'flex', gap: 12, alignItems: 'center', padding: 12, border: line, borderRadius: 10 } },
    h(Cover, { client, id: item.pic ? item.id : undefined, listed: true, name: item.name, size: 56 }),
    h('div', { style: { flex: 1, minWidth: 0 } },
      h('div', { style: { fontWeight: 600 } }, item.name),
      h('div', { style: { ...muted, display: '-webkit-box', WebkitLineClamp: 2, WebkitBoxOrient: 'vertical', overflow: 'hidden' } }, item.about || item.author)),
    item.followed || followed.has(item.url) ? h('span', { style: { ...muted, color: 'var(--color-success, var(--color-primary))', fontWeight: 600 } }, t('dir.followed'))
      : h(Button, { size: 'sm', onClick: () => void follow(item) }, t('dir.follow')));
  const grid = (items) => h('div', { style: { display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(min(100%, 340px), 1fr))', gap: 10 } }, items.map(card));
  return h('div', { style: { display: 'flex', flexDirection: 'column', gap: 12 } },
    h('form', { onSubmit: (e) => { e.preventDefault(); setQ(typed.trim()); }, style: { display: 'flex', gap: 8 } },
      h('div', { style: { flex: 1 } }, h(Input, { value: typed, maxLength: 100, placeholder: t('dir.search'), 'aria-label': t('dir.search'), onChange: (e) => { setTyped(e.target.value); if (!e.target.value) setQ(''); } })),
      h(Button, { type: 'submit', variant: 'secondary' }, t('dir.go'))),
    h('div', { style: { display: 'flex', flexWrap: 'wrap', gap: 6 } }, (data?.categories ?? []).map((c) => h('button', { key: c.name, type: 'button', 'aria-pressed': c.name === shownCat, onClick: () => { setTyped(''); setQ(''); onCat(c.name); },
      style: { ...plain, minHeight: 36, padding: '0 14px', borderRadius: 999, fontSize: 13, border: line, color: c.name === shownCat ? 'var(--color-primary)' : 'var(--color-foreground)', background: c.name === shownCat ? 'color-mix(in srgb, var(--color-primary) 12%, transparent)' : 'transparent' } }, c.name))),
    failed ? h(EmptyState, { icon: 'headphones', title: t('app.unreachable') }) : !data ? h(Loading, { label: t('app.loading') }) : grid(data.items),
    q && data?.more?.length ? h('div', null, h('h2', { style: { fontSize: 13 } }, t('dir.more')), grid(data.more)) : null,
    q && data && !data.items.length && !data.more?.length ? h('p', { style: muted }, t('dir.none')) : null,
    h('p', { style: muted }, t('dir.privacy')));
}

export function AddAddress({ api, onFollow }) {
  const t = api.i18n.t;
  const [url, setUrl] = useState('');
  const [busy, setBusy] = useState(false);
  const submit = async (e) => {
    e.preventDefault();
    if (!url.trim() || busy) return;
    setBusy(true);
    if (await onFollow(url.trim())) setUrl('');
    setBusy(false);
  };
  return h('form', { onSubmit: submit, style: { display: 'flex', flexDirection: 'column', gap: 8, maxWidth: 560 } },
    h('label', { style: { fontWeight: 600, fontSize: 14 } }, t('add.hint')),
    h(Input, { value: url, maxLength: 500, placeholder: 'https://…', 'aria-label': t('add.hint'), onChange: (e) => setUrl(e.target.value) }),
    h('div', null, h(Button, { type: 'submit' }, t(busy ? 'add.looking' : 'add.submit'))));
}
