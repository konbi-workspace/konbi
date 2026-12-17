// Minuteur: a stopwatch on each task one works on, stopped and started again, its time adding up.
import { createElement as h, useState } from 'react';
import { Button, Input } from '@plugin-host/ui';
import { getApi } from '../lib/host.js';
import { clock, hour } from '../lib/clock.js';
import { KEY, MAX_TRACKS, open, read, remove, spent, start, stop } from '../lib/tracks.js';
import { card, digits, row, small, useKept } from './parts.js';
import { TaskList } from './tasks.js';

export function Tracks() {
  const api = getApi();
  const t = api.i18n.t;
  const { value: tracks, now, change } = useKept(api, KEY, read);
  const [name, setName] = useState('');
  const [picking, setPicking] = useState(false);
  const [removing, setRemoving] = useState(null);             // the one asked to be removed
  if (!tracks) return null;
  const full = tracks.length >= MAX_TRACKS;
  const begin = (what) => { void change((list, at) => open(list, what, at)); setName(''); setPicking(false); };
  const at = (ms) => hour(ms, api.i18n.locale);
  return h('div', { style: { display: 'flex', flexDirection: 'column', gap: 16 } },
    h('form', { style: { ...card, display: 'flex', flexDirection: 'column', gap: 10 }, onSubmit: (e) => { e.preventDefault(); begin({ name }); } },
      h(Input, { value: name, 'aria-label': t('track.name'), placeholder: t('track.name'), maxLength: 200, onChange: (e) => setName(e.target.value) }),
      h('div', { style: row() },
        h(Button, { type: 'submit', icon: 'player-play' }, t('button.start')),
        h(Button, { variant: 'secondary', icon: 'square-check', 'aria-expanded': picking, onClick: () => setPicking(!picking) }, t('task.choose'))),
      full ? h('div', { style: small }, t('track.full', { count: MAX_TRACKS })) : null),
    picking ? h(TaskList, { choose: (task) => begin({ task }) }) : null,
    tracks.map((track) => {
      const title = track.title || t('track.unnamed');
      const running = Boolean(track.since);
      const last = track.sessions[track.sessions.length - 1];
      const count = track.sessions.length + (running ? 1 : 0);
      const state = running ? t('track.since', { time: at(track.since) }) : last ? t('track.stopped', { time: at(last.to) }) : '';
      return h('div', { key: track.id, 'data-testid': 'track', style: { ...card, ...(running ? { border: '1px solid var(--color-primary)' } : null) } },
        h('div', { style: row(12, { flexWrap: 'nowrap' }) },
          h('div', { style: { flex: 1, minWidth: 0 } },
            h('div', { style: { fontWeight: 600, overflowWrap: 'anywhere' } }, title),
            h('div', { style: small }, `${state} · ${t('track.sessions', { count })}`)),
          h('div', { role: 'timer', style: { ...digits, fontSize: 26, color: running ? 'var(--color-primary)' : undefined } }, clock(spent(track, now), false)),
          running
            ? h(Button, { variant: 'secondary', size: 'icon', icon: 'player-stop', 'aria-label': t('button.stop'), title: t('button.stop'), onClick: () => void change((list, when) => stop(list, track.id, when)) })
            : h(Button, { variant: 'secondary', size: 'icon', icon: 'player-play', 'aria-label': t('button.resume'), title: t('button.resume'), onClick: () => void change((list, when) => start(list, track.id, when)) }),
          h(Button, { variant: 'ghost', size: 'icon', icon: 'x', 'aria-label': t('button.remove'), title: t('button.remove'), onClick: () => setRemoving(track.id) })),
        removing === track.id ? h('div', { style: row(8, { marginTop: 10, flexWrap: 'nowrap' }) },
          h('span', { style: { ...small, flex: 1 } }, t('track.removeAsk')),
          h(Button, { size: 'sm', variant: 'destructive', onClick: () => { setRemoving(null); void change((list) => remove(list, track.id)); } }, t('button.remove')),
          h(Button, { size: 'sm', variant: 'ghost', onClick: () => setRemoving(null) }, t('button.keep'))) : null);
    }));
}
