// The player's own pieces: the song's tags scrolling across the top bar, in the file name's
// place, and the previous / stop / next buttons beside the browser's player.

import { createElement as h, useEffect, useLayoutEffect, useRef, useState } from 'react';
import * as music from '../lib/player.js';
import { songInfo } from '../lib/song-info.js';

/** "Title · Artist · Album · Year", the file's name when it says nothing. */
export function songLine(name, bytes) {
  const { title, artist, album, year } = songInfo(name, bytes);
  return [title, artist, album, String(year).slice(0, 4)].filter(Boolean).join(' · ');
}

const SPEED = 45;                                       // pixels a second

/** The line comes in from the end side and goes out the other; still when motion is unwelcome. */
export function SongTicker({ path, name, bytes }) {
  const [, again] = useState(0);
  useEffect(() => music.subscribe(() => again((n) => n + 1)), []);
  const playing = music.playerState();
  const line = songLine(name, playing.path === path && playing.bytes ? playing.bytes : bytes);   // the tags just saved
  const box = useRef(null);
  const text = useRef(null);
  useLayoutEffect(() => {
    const el = text.current, width = box.current?.clientWidth, length = el?.scrollWidth;
    if (!el?.animate || !width || globalThis.matchMedia?.('(prefers-reduced-motion: reduce)').matches) return undefined;
    const run = el.animate([{ transform: `translateX(${width}px)` }, { transform: `translateX(${-length}px)` }],
      { duration: ((width + length) / SPEED) * 1000, iterations: Infinity });
    return () => run.cancel();
  }, [line]);
  return h('div', { ref: box, title: name, 'data-testid': 'drive-song-info', style: { flex: '1 1 0', minWidth: 0, overflow: 'hidden', whiteSpace: 'nowrap', fontWeight: 600 } },
    h('span', { ref: text, style: { display: 'inline-block' } }, line));
}

const SHAPES = {
  previous: ['M6 5h2v14H6z', 'M19 5v14l-10-7z'],
  stop: ['M6 6h12v12H6z'],
  next: ['M16 5h2v14h-2z', 'M5 5l10 7-10 7z'],
};

export function PlayerButton({ kind, label, disabled = false, onClick }) {
  return h('button', { type: 'button', onClick, disabled, title: label, 'aria-label': label, 'data-testid': `drive-${kind}`,
    style: { display: 'flex', flex: 'none', alignItems: 'center', justifyContent: 'center', width: 40, height: 40, padding: 0, border: 0, borderRadius: 20, background: 'transparent', color: 'inherit', cursor: disabled ? 'default' : 'pointer', opacity: disabled ? 0.35 : 1 } },
    h('svg', { width: 22, height: 22, viewBox: '0 0 24 24', fill: 'currentColor', 'aria-hidden': true }, SHAPES[kind].map((d) => h('path', { key: d, d }))));
}
