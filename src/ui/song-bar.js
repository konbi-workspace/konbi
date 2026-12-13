// The player's own pieces: the song's tags scrolling across the top bar, in the file name's
// place, and the one bar holding the time and every button.

import { createElement as h, useEffect, useLayoutEffect, useRef, useState } from 'react';
import * as music from '../lib/player.js';
import { songInfo } from '../lib/song-info.js';

/** "Title · Artist · Album · Year", the file's name when it says nothing. */
export function songLine(name, bytes) {
  const { title, artist, album, year } = songInfo(name, bytes);
  return [title, artist, album, String(year).slice(0, 4)].filter(Boolean).join(' · ');
}

/**
 * A song on a phone: the webmail's header shows back, the scrolling line and the file's
 * actions in its ⋮. True once it does: the view then draws no bar of its own.
 */
export function useSongHeader({ api, song, items, press, onBack }) {
  const [, again] = useState(0);
  useEffect(() => music.subscribe(() => again((n) => n + 1)), []);
  const [shown, setShown] = useState(false);
  const playing = music.playerState();
  const title = song ? songLine(song.name, playing.path === song.path && playing.bytes ? playing.bytes : song.bytes) : '';
  const list = song ? items() : [];
  const sent = JSON.stringify(list.map(({ id, label, icon, danger, separated }) => ({ id, label, icon, danger, separated })));
  useEffect(() => {
    if (!song) return undefined;
    let live = true;
    void Promise.resolve(api.ui.setPhoneHeader?.({ title, lead: 'back', scroll: true, items: JSON.parse(sent) }))
      .then((yes) => { if (live) setShown(yes === true); }, () => {});
    return () => { live = false; };
  }, [!!song, title, sent]);
  useEffect(() => () => { void Promise.resolve(api.ui.setPhoneHeader?.(null)).catch(() => {}); setShown(false); }, [!!song]);
  const seen = useRef(press?.n ?? 0);
  useEffect(() => {
    const n = press?.n ?? 0;
    if (n > seen.current && song) {
      if (press.id === 'back') void onBack();
      else list.find((item) => item.id === press.id)?.onSelect();
    }
    seen.current = n;
  }, [press?.n]);
  return !!song && shown;
}

const SPEED = 45;                                       // pixels a second

/** Still when it fits; else it goes round, coming back from the end side (unless motion is unwelcome). */
export function SongTicker({ path, name, bytes }) {
  const [, again] = useState(0);
  useEffect(() => music.subscribe(() => again((n) => n + 1)), []);
  const playing = music.playerState();
  const line = songLine(name, playing.path === path && playing.bytes ? playing.bytes : bytes);   // the tags just saved
  const box = useRef(null);
  const text = useRef(null);
  const [width, setWidth] = useState(0);              // the room it has, which a turned phone changes
  useLayoutEffect(() => {
    const measure = () => setWidth(box.current?.clientWidth ?? 0);
    measure();
    if (typeof ResizeObserver === 'undefined' || !box.current) return undefined;
    const watch = new ResizeObserver(measure);
    watch.observe(box.current);
    return () => watch.disconnect();
  }, []);
  useLayoutEffect(() => {
    const el = text.current, length = el?.scrollWidth;
    if (!el?.animate || !width || length <= width || globalThis.matchMedia?.('(prefers-reduced-motion: reduce)').matches) return undefined;
    // First readable from its start, then out, and back in from the other side.
    const total = width + length, ms = (total / SPEED) * 1000 + 2000, pause = 2000 / ms;
    const run = el.animate([{ transform: 'translateX(0)', offset: 0 }, { transform: 'translateX(0)', offset: pause },
      { transform: `translateX(${-length}px)`, offset: pause + (1 - pause) * (length / total) },
      { transform: `translateX(${width}px)`, offset: pause + (1 - pause) * (length / total) },
      { transform: 'translateX(0)', offset: 1 }], { duration: ms, iterations: Infinity });
    return () => run.cancel();
  }, [line, width]);
  return h('div', { ref: box, title: name, 'data-testid': 'drive-song-info', style: { flex: '1 1 0', minWidth: 0, overflow: 'hidden', whiteSpace: 'nowrap', fontWeight: 600 } },
    h('span', { ref: text, style: { display: 'inline-block' } }, line));
}

const SHAPES = {
  previous: ['M6 5h2v14H6z', 'M19 5v14l-10-7z'],
  play: ['M7 4l13 8-13 8z'],
  pause: ['M7 5h4v14H7z', 'M13 5h4v14h-4z'],
  stop: ['M6 6h12v12H6z'],
  next: ['M16 5h2v14h-2z', 'M5 5l10 7-10 7z'],
  sound: ['M4 9h4l5-4v14l-5-4H4z', 'M15 8.5a5 5 0 010 7v-2a3 3 0 000-3z'],
  muted: ['M4 9h4l5-4v14l-5-4H4z', 'M15 10l1.2-1.2 2 2 2-2L21.4 10l-2 2 2 2-1.2 1.2-2-2-2 2L15 14l2-2z'],
};

function BarButton({ kind, label, disabled = false, onClick }) {
  return h('button', { type: 'button', onClick, disabled, title: label, 'aria-label': label, 'data-testid': `drive-${kind}`,
    style: { display: 'flex', flex: 'none', alignItems: 'center', justifyContent: 'center', width: 40, height: 40, padding: 0, border: 0, borderRadius: 20, background: 'transparent', color: 'inherit', cursor: disabled ? 'default' : 'pointer', opacity: disabled ? 0.35 : 1 } },
    h('svg', { width: 22, height: 22, viewBox: '0 0 24 24', fill: 'currentColor', 'aria-hidden': true }, SHAPES[kind].map((d) => h('path', { key: d, d }))));
}

export const clock = (seconds) => {
  if (!Number.isFinite(seconds) || seconds < 0) return '0:00';
  const s = Math.floor(seconds), m = Math.floor(s / 60), two = (n) => String(n).padStart(2, '0');
  return m < 60 ? `${m}:${two(s % 60)}` : `${Math.floor(m / 60)}:${two(m % 60)}:${two(s % 60)}`;
};

/** Where the song is and whether it plays, as the audio element says. */
function useElement() {
  const [, again] = useState(0);
  useEffect(() => {
    const el = music.element();
    const redraw = () => again((n) => n + 1);
    const events = ['play', 'pause', 'ended', 'timeupdate', 'durationchange', 'loadedmetadata', 'volumechange', 'emptied'];
    for (const e of events) el.addEventListener(e, redraw);
    redraw();
    return () => { for (const e of events) el.removeEventListener(e, redraw); };
  }, []);
  return music.element();
}

/** The one bar of the player: the song's time, then every button. `children` end the row. */
export function PlayerBar({ t, previous, next, onStop, children }) {
  const el = useElement();
  const length = Number.isFinite(el.duration) ? el.duration : 0;
  const playing = !el.paused && !el.ended;
  const time = { flex: 'none', minWidth: 36, fontSize: 12, fontVariantNumeric: 'tabular-nums', color: 'var(--color-muted-foreground)' };
  return h('div', { 'data-testid': 'drive-player-bar', style: { width: '100%', maxWidth: 520, display: 'flex', flexDirection: 'column', gap: 2, padding: '8px 10px', borderRadius: 16, border: '1px solid var(--color-border)', background: 'var(--color-secondary, transparent)', boxSizing: 'border-box' } },
    h('div', { style: { display: 'flex', alignItems: 'center', gap: 8 } },
      h('span', { style: time }, clock(el.currentTime)),
      h('input', { type: 'range', min: 0, max: length || 1, step: 'any', value: Math.min(el.currentTime || 0, length || 1), disabled: !length, 'aria-label': t('player.seek'), 'aria-valuetext': clock(el.currentTime),
        onChange: (e) => { el.currentTime = Number(e.target.value); }, style: { flex: 1, minWidth: 0, accentColor: 'var(--color-primary)' } }),
      h('span', { style: { ...time, textAlign: 'end' } }, clock(length))),
    h('div', { style: { display: 'flex', flexWrap: 'wrap', alignItems: 'center', justifyContent: 'center', gap: 2 } },
      h(BarButton, { kind: 'previous', label: t('player.previous'), disabled: !previous, onClick: previous }),
      h(BarButton, { kind: playing ? 'pause' : 'play', label: t(playing ? 'player.pause' : 'player.play'), onClick: () => { if (playing) el.pause(); else el.play()?.catch?.(() => {}); } }),
      h(BarButton, { kind: 'stop', label: t('player.stop'), onClick: onStop }),
      h(BarButton, { kind: 'next', label: t('player.next'), disabled: !next, onClick: next }),
      h(BarButton, { kind: el.muted ? 'muted' : 'sound', label: t(el.muted ? 'player.unmute' : 'player.mute'), onClick: () => { el.muted = !el.muted; } }),
      children));
}
