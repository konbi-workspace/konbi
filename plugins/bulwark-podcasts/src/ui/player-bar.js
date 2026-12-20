// The player: a bar under every view, and the full screen ("playing").
import { createElement as h } from 'react';
import { ToolbarButton } from '@plugin-host/ui';
import * as player from '../lib/player.js';
import { Cover, Round, clock, line, muted, plain } from './bits.js';

const pill = { ...plain, minHeight: 44, padding: '0 14px', borderRadius: 999, fontSize: 13, fontWeight: 600, color: 'var(--color-primary)', background: 'color-mix(in srgb, var(--color-primary) 12%, transparent)', whiteSpace: 'nowrap' };

function Track({ t, state }) {
  return h('div', { style: { flex: 1, minWidth: 0 } },
    h('input', { type: 'range', min: 0, max: Math.max(1, Math.floor(state.length)), value: Math.floor(state.at), 'aria-label': t('player.position'), onChange: (e) => player.seek(Number(e.target.value)), style: { width: '100%', accentColor: 'var(--color-primary)' } }),
    h('div', { style: { ...muted, display: 'flex', justifyContent: 'space-between' } }, h('span', null, clock(state.at)), h('span', null, clock(state.length))));
}

const status = (t, state) => (state.failed ? t('player.failed') : state.loading !== null ? t('player.loading', { percent: state.loading }) : state.episode.showTitle);
const Toggle = ({ t, state, size }) => h(Round, { icon: state.playing ? 'pause' : 'play', label: t(state.playing ? 'player.pause' : 'player.play'), main: true, size, onClick: player.toggle });

export function Bar({ api, client, state, narrow, onOpen }) {
  const t = api.i18n.t;
  const e = state.episode;
  if (!e) return null;
  return h('div', { 'data-testid': 'player-bar', style: { flex: 'none', display: 'flex', alignItems: 'center', gap: 10, padding: '8px 12px', borderTop: line, background: 'var(--color-secondary, var(--color-background))' } },
    h('button', { type: 'button', onClick: onOpen, style: { ...plain, display: 'flex', alignItems: 'center', gap: 10, minWidth: 0, flex: narrow ? 1 : '0 1 280px' } },
      h(Cover, { client, id: e.show, name: e.showTitle, size: 44 }),
      h('span', { style: { minWidth: 0 } },
        h('span', { style: { display: 'block', fontSize: 14, fontWeight: 600, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' } }, e.title),
        h('span', { style: { ...muted, display: 'block', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' } }, status(t, state)))),
    narrow ? null : h(Round, { icon: 'back', text: '15', label: t('player.back'), onClick: () => player.skip(-15) }),
    h(Toggle, { t, state, size: 44 }),
    h(Round, { icon: 'forward', text: '30', label: t('player.forward'), onClick: () => player.skip(30) }),
    narrow ? null : h(Track, { t, state }),
    narrow ? null : h('button', { type: 'button', onClick: player.nextRate, style: pill }, t('player.speed', { rate: state.rate })),
    narrow ? null : h(ToolbarButton, { icon: 'x', label: t('player.close'), compact: true, onClick: player.close }));
}

export function Playing({ api, client, state }) {
  const t = api.i18n.t;
  const e = state.episode;
  if (!e) return null;
  return h('div', { 'data-testid': 'playing', style: { display: 'flex', flexDirection: 'column', alignItems: 'center', gap: 18, padding: '24px 16px', maxWidth: 420, margin: '0 auto', textAlign: 'center' } },
    h(Cover, { client, id: e.show, name: e.showTitle, size: 220 }),
    h('div', null, h('div', { style: { fontSize: 18, fontWeight: 700 } }, e.title), h('div', { style: muted }, status(t, state))),
    h('div', { style: { width: '100%', display: 'flex' } }, h(Track, { t, state })),
    h('div', { style: { display: 'flex', alignItems: 'center', gap: 24 } },
      h(Round, { icon: 'back', text: '15', label: t('player.back'), size: 56, onClick: () => player.skip(-15) }),
      h(Toggle, { t, state, size: 72 }),
      h(Round, { icon: 'forward', text: '30', label: t('player.forward'), size: 56, onClick: () => player.skip(30) })),
    h('div', { style: { display: 'flex', flexWrap: 'wrap', justifyContent: 'center', gap: 8 } },
      h('button', { type: 'button', onClick: player.nextRate, style: pill }, t('player.speed', { rate: state.rate })),
      h('button', { type: 'button', onClick: player.nextSleep, style: pill }, state.sleep ? t('player.sleepIn', { min: state.sleep }) : t('player.sleep')),
      h('button', { type: 'button', onClick: player.close, style: pill }, t('player.close'))));
}
