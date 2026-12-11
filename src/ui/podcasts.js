// Podcasts: the shows followed, the episodes to hear, and the player (lib/player.js). The sound goes
// on when the page is left: the page is kept loaded and the app bar shows five small bars.
import { createElement as h, useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react';
import { Button, EmptyState, Input, Loading, ToolbarButton } from '@plugin-host/ui';
import * as music from '../lib/player.js';
import { Out, Picture, line, muted } from './common.js';

const row = { display: 'flex', alignItems: 'center', gap: 12, padding: '8px 0', borderBottom: line };

function usePlayer() {
  const [, again] = useState(0);
  useEffect(() => music.subscribe(() => again((n) => n + 1)), []);
  return music.playerState();
}

const minutes = (seconds, t) => (seconds >= 60 ? t('pod.minutes', { count: Math.round(seconds / 60) }) : '');

function Episode({ api, e, list, showTitle, state }) {
  const t = api.i18n.t;
  const locale = api.i18n.locale || undefined;
  const now = state.episode?.id === e.id;
  const when = e.at ? new Intl.DateTimeFormat(locale, { dateStyle: 'medium' }).format(new Date(e.at * 1000)) : '';
  const start = () => void music.play({ id: e.id, title: e.title, showTitle, pos: e.pos, done: e.done }, list.map((x) => ({ id: x.id, title: x.title, showTitle: x.showTitle ?? showTitle, pos: x.pos, done: x.done })));
  return h('div', { style: row, 'data-testid': 'episode', 'data-playing': now || undefined },
    h(ToolbarButton, { icon: now && state.loading === null && state.episode && !state.failed ? 'headphones' : 'player-play', label: t('pod.play', { title: e.title }), compact: true, onClick: start }),
    h('div', { style: { flex: 1, minWidth: 0 } },
      h('div', { style: { fontWeight: e.done ? 400 : 600, opacity: e.done ? 0.65 : 1, overflowWrap: 'anywhere' } }, e.title),
      h('div', { style: muted }, [showTitle, when, minutes(e.duration, t), e.done ? t('pod.heard') : e.pos ? t('pod.resume', { min: Math.max(1, Math.round(e.pos / 60)) }) : null].filter(Boolean).join(' · ')),
      e.summary ? h('div', { style: { ...muted, marginTop: 2, display: '-webkit-box', WebkitLineClamp: 2, WebkitBoxOrient: 'vertical', overflow: 'hidden' } }, e.summary) : null),
    now && state.loading !== null ? h('span', { style: muted, 'data-testid': 'loading' }, `${state.loading} %`) : null,
    now && state.failed ? h('span', { style: muted }, t('pod.failed')) : null);
}

/** The player's bar: the browser's own controls, and a way to stop. */
function Bar({ api, state }) {
  const t = api.i18n.t;
  const slot = useRef(null);
  useLayoutEffect(() => music.attach(slot.current), [Boolean(state.episode)]);
  if (!state.episode) return h('div', { ref: slot, style: { display: 'none' } });
  return h('div', { 'data-testid': 'podcast-bar', style: { position: 'sticky', bottom: 0, display: 'flex', alignItems: 'center', gap: 8, padding: '8px 12px', borderTop: line, background: 'var(--color-background)' } },
    h('div', { style: { minWidth: 0, flex: '0 1 220px' } },
      h('div', { style: { fontSize: 13, fontWeight: 600, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' } }, state.episode.title),
      h('div', { style: { ...muted, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' } }, state.loading !== null ? t('pod.loading', { percent: state.loading }) : state.episode.showTitle)),
    h('div', { ref: slot, style: { flex: 1, minWidth: 0 } }),
    h(ToolbarButton, { icon: 'x', label: t('pod.close'), compact: true, onClick: () => music.close() }));
}

export function Podcasts({ api, client, onExplore, notify }) {
  const t = api.i18n.t;
  const [data, setData] = useState(null);
  const [open, setOpen] = useState(null);            // the show whose episodes are listed
  const [show, setShow] = useState(null);
  const [url, setUrl] = useState('');
  const [busy, setBusy] = useState(false);
  const [failed, setFailed] = useState(false);
  const state = usePlayer();
  useEffect(() => { music.setApi(api, client); }, [api, client]);

  const load = useCallback(async () => {
    try {
      setData(await client.podcasts());
      if (open) setShow(await client.podcast(open));
      setFailed(false);
    } catch { setFailed(true); }
  }, [client, open]);
  useEffect(() => { void load(); }, [load]);
  // A little later: what was heard or fetched meanwhile.
  useEffect(() => { const timer = setInterval(() => void load(), 60_000); return () => clearInterval(timer); }, [load]);

  const add = async (e) => {
    e.preventDefault();
    if (!url.trim() || busy) return;
    setBusy(true);
    try {
      const said = await client.addPodcast(url.trim());
      notify({ failed: !['added', 'known'].includes(said.result), text: t(`pod.result.${said.result}`) });
      if (said.result === 'added') { setUrl(''); await load(); }
    } catch { notify({ failed: true, text: t('app.failed') }); }
    setBusy(false);
  };
  const remove = async (s) => {
    try { await client.removePodcast(s.id); notify({ text: t('pod.removed', { name: s.title }) }); setOpen(null); setShow(null); await load(); } catch { notify({ failed: true, text: t('app.failed') }); }
  };

  if (failed && !data) return h(EmptyState, { icon: 'headphones', title: t('app.unreachable') });
  if (!data) return h(Loading, { label: t('app.loading') });
  const bar = h(Bar, { api, state });
  if (open && show) {
    return h('div', { 'data-testid': 'podcast-show' },
      h('div', { style: { display: 'flex', alignItems: 'center', gap: 8, marginBottom: 8 } },
        h(ToolbarButton, { icon: 'arrow-left', label: t('common.back'), compact: true, onClick: () => { setOpen(null); setShow(null); } }),
        h('strong', { style: { flex: 1, minWidth: 0 } }, show.title),
        show.link ? h(Out, { api, url: show.link, style: muted }, t('pod.site')) : null,
        h(Button, { variant: 'ghost', size: 'sm', onClick: () => void remove(show) }, t('pod.remove'))),
      show.episodes.length ? show.episodes.map((e) => h(Episode, { key: e.id, api, e, list: show.episodes, showTitle: show.title, state })) : h('p', { style: muted }, t('pod.noEpisodes')),
      bar);
  }
  return h('div', { 'data-testid': 'podcasts', style: { display: 'flex', flexDirection: 'column', gap: 12 } },
    h('form', { onSubmit: add, style: { display: 'flex', flexWrap: 'wrap', gap: 8 } },
      h('div', { style: { flex: '1 1 260px' } }, h(Input, { value: url, maxLength: 500, placeholder: t('pod.url'), 'aria-label': t('pod.url'), onChange: (e) => setUrl(e.target.value) })),
      h(Button, { type: 'submit', busy }, t('pod.add')),
      h(Button, { variant: 'secondary', icon: 'compass', onClick: onExplore }, t('pod.find'))),
    data.latest.length ? h('div', null, h('h2', { style: { fontSize: 13, fontWeight: 600, margin: '8px 0 0' } }, t('pod.toHear')),
      data.latest.map((e) => h(Episode, { key: e.id, api, e, list: data.latest, showTitle: e.showTitle, state }))) : null,
    h('h2', { style: { fontSize: 13, fontWeight: 600, margin: '8px 0 0' } }, t('pod.shows')),
    data.shows.length ? data.shows.map((s) => h('div', { key: s.id, style: row, 'data-testid': 'podcast' },
      h(Picture, { client, id: `cover:${s.id}`, later: true, style: { width: 44, height: 44, borderRadius: 6, objectFit: 'cover', flex: 'none' } }),
      h('button', { type: 'button', onClick: () => setOpen(s.id), style: { flex: 1, minWidth: 0, background: 'none', border: 0, padding: 0, font: 'inherit', textAlign: 'start', cursor: 'pointer', color: 'inherit' } },
        h('div', { style: { fontWeight: 600 } }, s.title),
        h('div', { style: muted }, s.unplayed ? t('pod.unplayed', { count: s.unplayed }) : t('pod.upToDate'))),
      h(Button, { variant: 'ghost', size: 'sm', onClick: () => void remove(s) }, t('pod.remove'))))
      : h('p', { style: muted }, t('pod.none')),
    bar);
}
