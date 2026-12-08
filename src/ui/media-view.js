// Sound and video in Drive's preview (SPEC F29): the browser's own player on the file's
// bytes, and under a song the folder's other songs. A sound or video starts when its file is
// opened (a browser may refuse: the player's own button is there); choosing a song in that
// list plays it, and so does the end of the one before. Under a song: its cover when the file
// holds one, and bars that follow the sound (Web Audio, no library; SPEC F35).

import { createElement as h, useEffect, useMemo, useRef, useState } from 'react';
import { FileIcon } from '@plugin-host/ui';
import { coverBlob } from '../lib/cover.js';
import { parentPath } from '../lib/paths.js';
import { previewKind } from '../lib/preview.js';
import { openRoute, pagePath, viewPath } from '../lib/routes.js';
import { sortList } from '../lib/sort.js';
import { useSort } from './use-sort.js';

let toPlay = null;                                      // the song chosen to play once it is open

/** `inPane`: beside the list, where another song is selected rather than opened full size. */
export function MediaView({ api, client, path, kind, url, name, inPane = false, onFail }) {
  // The frame can't download by itself (the file's actions can), and offers full screen
  // only where the webmail lets it.
  const controlsList = typeof document !== 'undefined' && document.fullscreenEnabled ? 'nodownload' : 'nodownload nofullscreen';
  const player = { src: url, controls: true, controlsList, preload: 'metadata', autoPlay: true, 'aria-label': name, 'data-testid': `drive-${kind}`, onError: onFail };
  if (kind === 'video') {
    return h('div', { style: { flex: 1, minHeight: 0, display: 'flex', alignItems: 'center', justifyContent: 'center', background: '#000' } },
      h('video', { ...player, playsInline: true, style: { width: '100%', height: '100%', minHeight: 0, objectFit: 'contain' } }));
  }
  return h(SongView, { api, client, path, name, player, inPane });
}

/** The folder's songs, in the order of Drive's list. */
function useSongs(api, client, path) {
  const [entries, setEntries] = useState([]);
  const [sort] = useSort(api);
  useEffect(() => {
    let live = true;
    client.list(parentPath(path)).then((list) => { if (live) setEntries(list); }, () => {});   // the song plays without them
    return () => { live = false; };
  }, [client, path]);
  return useMemo(() => sortList(entries, sort, api.i18n.getLocale?.()).filter((e) => !e.isDir && previewKind(e.name) === 'audio'), [entries, sort]);
}

/** The picture inside the song's file, as an address to show, or null. */
function useCover(url) {
  const [cover, setCover] = useState(null);
  useEffect(() => {
    const stop = new AbortController();
    let made = null;
    setCover(null);
    coverBlob(url, stop.signal).then((blob) => { if (blob && !stop.signal.aborted) { made = URL.createObjectURL(blob); setCover(made); } });
    return () => { stop.abort(); if (made) URL.revokeObjectURL(made); };
  }, [url]);
  return cover;
}

const BARS = 32;

/** Bars that follow the sound of `audio`. The sound goes through the page's audio graph only once the
 *  browser lets it run (a suspended graph would make the song silent), and nothing moves while paused. */
function Bars({ audio }) {
  const canvas = useRef(null);
  useEffect(() => {
    const el = audio.current;
    const g = canvas.current?.getContext?.('2d');
    if (!el || !g) return undefined;
    const quiet = typeof matchMedia === 'function' && matchMedia('(prefers-reduced-motion: reduce)').matches;
    let context = null, analyser = null, frame = 0, level = new Array(BARS).fill(0);
    const bins = new Uint8Array(64);
    const draw = () => {
      frame = 0;
      const c = canvas.current;
      if (!c) return;
      const ratio = window.devicePixelRatio || 1, w = Math.max(1, Math.round(c.clientWidth * ratio)), h = Math.max(1, Math.round(c.clientHeight * ratio));
      if (c.width !== w || c.height !== h) { c.width = w; c.height = h; }
      const playing = !el.paused && !el.ended && analyser && !quiet;
      if (playing) analyser.getByteFrequencyData(bins);
      let moving = false;
      for (let i = 0; i < BARS; i += 1) {
        const target = playing ? bins[Math.min(63, 1 + Math.floor(i * 1.4))] / 255 : 0;
        level[i] += (target - level[i]) * (target > level[i] ? 0.6 : 0.15);   // up fast, down slowly
        if (level[i] > 0.01) moving = true;
      }
      g.clearRect(0, 0, w, h);
      g.fillStyle = getComputedStyle(c).color;
      const slot = w / BARS, bar = slot * 0.62;
      for (let i = 0; i < BARS; i += 1) {
        const bh = Math.max(ratio * 3, level[i] * h);
        g.globalAlpha = 0.45 + 0.55 * level[i];
        g.beginPath();
        (g.roundRect || g.rect).call(g, i * slot + (slot - bar) / 2, h - bh, bar, bh, bar / 2);
        g.fill();
      }
      g.globalAlpha = 1;
      if (playing || moving) frame = requestAnimationFrame(draw);
    };
    const start = () => { if (!frame) frame = requestAnimationFrame(draw); };
    let starting = false;
    const connect = () => {
      if (analyser || starting || quiet) return;
      const Audio = window.AudioContext || window.webkitAudioContext;
      if (!Audio) return;
      starting = true;
      context = new Audio();
      context.resume().then(() => {
        if (context.state !== 'running') { starting = false; return; }
        const source = context.createMediaElementSource(el);
        const node = context.createAnalyser();
        node.fftSize = 128; node.smoothingTimeConstant = 0.75;
        source.connect(node); node.connect(context.destination);
        analyser = node; start();
      }, () => { starting = false; });
    };
    const onPlay = () => { connect(); start(); };
    el.addEventListener('play', onPlay); el.addEventListener('pause', start); el.addEventListener('ended', start);
    if (!el.paused) onPlay(); else draw();
    return () => {
      el.removeEventListener('play', onPlay); el.removeEventListener('pause', start); el.removeEventListener('ended', start);
      if (frame) cancelAnimationFrame(frame);
      context?.close?.().catch?.(() => {});
    };
  }, [audio]);
  return h('canvas', { ref: canvas, 'data-testid': 'drive-bars', 'aria-hidden': 'true', style: { width: '100%', maxWidth: 520, height: 56, color: 'var(--color-primary)' } });
}

function SongView({ api, client, path, name, player, inPane }) {
  const songs = useSongs(api, client, path);
  const audio = useRef(null);
  const current = useRef(null);
  const cover = useCover(player.src);
  useEffect(() => {
    const wanted = toPlay === path;
    toPlay = null;
    // A browser may still refuse: the player's own button is there.
    if (wanted) audio.current?.play()?.catch?.(() => {});
  }, []);
  useEffect(() => { current.current?.scrollIntoView?.({ block: 'nearest' }); }, [songs]);
  const play = (song) => {
    if (song.path === path) { audio.current?.play()?.catch?.(() => {}); return; }
    toPlay = song.path;
    void openRoute(api, (inPane ? pagePath : viewPath)(song.path));
  };
  const next = () => { const song = songs[songs.findIndex((e) => e.path === path) + 1]; if (song) play(song); };

  return h('div', { style: { flex: 1, minHeight: 0, display: 'flex', flexDirection: 'column' } },
    h('div', { style: { flex: songs.length > 1 ? 'none' : 1, display: 'flex', flexDirection: 'column', alignItems: 'center', justifyContent: 'center', gap: 12, padding: 20, textAlign: 'center' } },
      cover
        ? h('img', { src: cover, alt: '', 'data-testid': 'drive-cover', style: { width: 'min(220px, 50vw)', aspectRatio: '1', objectFit: 'cover', borderRadius: 12, boxShadow: '0 6px 24px rgba(0,0,0,.28)' } })
        : h(FileIcon, { name, size: 'lg' }),
      h('div', { style: { overflowWrap: 'anywhere', maxWidth: 520 } }, name),
      h(Bars, { audio }),
      h('audio', { ...player, ref: audio, onEnded: next, style: { width: '100%', maxWidth: 520 } })),
    songs.length > 1 ? h('ul', { 'data-testid': 'drive-songs', 'aria-label': api.i18n.t('view.songs'), style: { flex: 1, minHeight: 0, overflow: 'auto', margin: 0, padding: 4, listStyle: 'none', borderTop: '1px solid var(--color-border)' } },
      songs.map((song) => {
        const on = song.path === path;
        return h('li', { key: song.path, ref: on ? current : null },
          h('button', { type: 'button', 'aria-current': on ? 'true' : undefined, onClick: () => play(song),
            style: { display: 'flex', alignItems: 'center', gap: 8, width: '100%', minHeight: 36, padding: '6px 10px', border: 0, borderRadius: 6, cursor: 'pointer', textAlign: 'start', font: 'inherit', color: 'inherit',
              background: on ? 'color-mix(in srgb, var(--color-primary) 14%, transparent)' : 'transparent', fontWeight: on ? 600 : 400 } },
            h(FileIcon, { name: song.name, size: 'sm' }),
            h('span', { style: { minWidth: 0, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' } }, song.name)));
      })) : null);
}
