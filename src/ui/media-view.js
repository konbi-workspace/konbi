// Sound and video in Drive's preview (SPEC F29): the browser's own player on the file's
// bytes, and under a song the folder's other songs. A sound or video starts when its file is
// opened (a browser may refuse: the player's own button is there); choosing a song in that
// list plays it, and so does the end of the one before. Space pauses and plays; the phone's lock
// screen and headphones get the title, the cover and play / pause / previous / next (Media Session).
// Going through files with the arrow keys does not start each one (F36). Under a song: its cover when the file
// holds one, and bars that follow the sound (Web Audio, no library; SPEC F35).

import { createElement as h, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { Button, FileIcon } from '@plugin-host/ui';
import { CACHE_EACH } from '../lib/cache.js';
import { coverBlob } from '../lib/cover.js';
import { imageKey as songKey } from '../lib/image-urls.js';
import { keepSong, peekSong } from '../lib/song-urls.js';
import { parentPath } from '../lib/paths.js';
import { previewKind } from '../lib/preview.js';
import { openRoute, pagePath, viewPath } from '../lib/routes.js';
import { sortList } from '../lib/sort.js';
import { useSort } from './use-sort.js';
import { canEditTags, TagEditor } from './tag-editor.js';

// Arrow keys go through the files; the one that comes up is not started (a click, Enter or a
// chosen song starts it). The last arrow key's moment is kept to tell the two apart.
let lastArrow = 0;
if (typeof document !== 'undefined') {
  document.addEventListener('keydown', (e) => { if (/^Arrow(Up|Down|Left|Right)$/.test(e.key)) lastArrow = Date.now(); }, true);
  for (const type of ['pointerdown', 'click']) document.addEventListener(type, () => { lastArrow = 0; }, true);   // a click opens: start it
}
const afterArrow = () => Date.now() - lastArrow < 800;

/** Space plays and pauses the open sound or video, unless it is meant for something else (a field, a button). */
function useSpaceKey(media) {
  useEffect(() => {
    const onKey = (e) => {
      if (e.key !== ' ' && e.key !== 'Spacebar') return;
      const el = e.target;
      if (e.defaultPrevented || e.ctrlKey || e.metaKey || e.altKey) return;
      if (el?.closest?.('input, textarea, select, button, a, [contenteditable="true"], [role="textbox"], .cm-editor')) return;
      const m = media.current;
      if (!m) return;
      e.preventDefault();
      if (m.paused) m.play()?.catch?.(() => {}); else m.pause();
    };
    document.addEventListener('keydown', onKey);
    return () => document.removeEventListener('keydown', onKey);
  }, [media]);
}

/** What the lock screen and headphones show and do (Media Session): the title, the cover, play, pause, previous, next. */
function useLockScreen({ name, folder, cover, media, previous, next }) {
  const latest = useRef({});
  latest.current = { previous, next };                  // the newest ones, without setting the handlers again at each render
  const [hasPrevious, hasNext] = [!!previous, !!next];
  useEffect(() => {
    const session = typeof navigator !== 'undefined' ? navigator.mediaSession : null;
    if (!session) return undefined;
    try {
      session.metadata = new MediaMetadata({ title: name.replace(/\.[^.]+$/, ''), artist: folder || '', artwork: cover ? [{ src: cover }] : [] });
    } catch { /* not supported */ }
    const set = (action, fn) => { try { session.setActionHandler(action, fn); } catch { /* not supported */ } };
    set('play', () => media.current?.play()?.catch?.(() => {}));
    set('pause', () => media.current?.pause());
    set('previoustrack', hasPrevious ? () => latest.current.previous?.() : null);
    set('nexttrack', hasNext ? () => latest.current.next?.() : null);
    return () => { for (const a of ['play', 'pause', 'previoustrack', 'nexttrack']) set(a, null); try { session.metadata = null; } catch { /* */ } };
  }, [name, folder, cover, media, hasPrevious, hasNext]);
}

let toPlay = null;                                      // the song chosen to play once it is open

/** `inPane`: beside the list, where another song is selected rather than opened full size. */
export function MediaView({ api, client, path, kind, url, name, bytes = null, inPane = false, onFail, onChanged }) {
  // The frame can't download by itself (the file's actions can), and offers full screen
  // only where the webmail lets it.
  const controlsList = typeof document !== 'undefined' && document.fullscreenEnabled ? 'nodownload' : 'nodownload nofullscreen';
  const [auto] = useState(() => !afterArrow());              // not when the arrow keys brought it up
  const player = { src: url, controls: true, controlsList, preload: 'metadata', autoPlay: auto, 'aria-label': name, 'data-testid': `drive-${kind}`, onError: onFail };
  if (kind === 'video') return h(VideoView, { name, folder: parentPath(path), player });
  return h(SongView, { api, client, path, name, url, player: { ...player, src: undefined, autoPlay: undefined }, bytes, inPane, onChanged });
}

function VideoView({ name, folder, player }) {
  const video = useRef(null);
  useSpaceKey(video);
  useLockScreen({ name, folder: folder.split('/').filter(Boolean).pop(), cover: null, media: video });
  return h('div', { style: { flex: 1, minHeight: 0, display: 'flex', alignItems: 'center', justifyContent: 'center', background: '#000' } },
    h('video', { ...player, ref: video, playsInline: true, style: { width: '100%', height: '100%', minHeight: 0, objectFit: 'contain' } }));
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
function useCover(bytes) {
  const [cover, setCover] = useState(null);
  useEffect(() => {
    const blob = bytes ? coverBlob(bytes) : null;
    const made = blob ? URL.createObjectURL(blob) : null;
    setCover(made);
    return () => { if (made) URL.revokeObjectURL(made); };
  }, [bytes]);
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

/** The next two songs and the one before are fetched, one after the other, while this one plays (F39). */
function useSongsAhead(client, songs, at) {
  useEffect(() => {
    if (at < 0) return undefined;
    let live = true;
    (async () => {
      for (const song of [songs[at + 1], songs[at + 2], songs[at - 1]]) {
        if (!live || !song || song.size > CACHE_EACH || peekSong(songKey(song))) continue;
        try { const got = await client.read(song); if (live) keepSong(songKey(song), song, got); } catch { /* it is fetched when its turn comes */ }
      }
    })();
    return () => { live = false; };
  }, [client, songs, at]);
}

// One player from song to song: only its address changes, so nothing is rebuilt between two
// songs and a phone keeps letting it play.
function SongView({ api, client, path, name, url, player, bytes, inPane, onChanged }) {
  const songs = useSongs(api, client, path);
  const audio = useRef(null);
  const current = useRef(null);
  const [edited, setEdited] = useState(null);           // {path, bytes}: the file as saved from the form
  const cover = useCover(edited?.path === path ? edited.bytes : bytes);
  const [editingPath, setEditing] = useState(null);     // the song whose info is being edited (F38)
  const editing = editingPath === path;
  useLayoutEffect(() => {
    const el = audio.current;
    if (!el) return;
    const wanted = toPlay === path;
    toPlay = null;
    // Already there when it was started from the song before.
    if (el.getAttribute('src') !== url) { el.autoplay = wanted || !afterArrow(); el.src = url; }
    // A browser may still refuse: the player's own button is there.
    if (wanted && el.paused) el.play()?.catch?.(() => {});
  }, [url]);
  useEffect(() => { current.current?.scrollIntoView?.({ block: 'nearest' }); }, [songs, path]);
  const at = songs.findIndex((e) => e.path === path);
  useSongsAhead(client, songs, at);
  const play = (song) => {
    if (song.path === path) { audio.current?.play()?.catch?.(() => {}); return; }
    toPlay = song.path;
    // Fetched ahead: it starts at once, and the page follows.
    const ready = peekSong(songKey(song));
    const el = audio.current;
    if (ready && el) { el.autoplay = true; el.src = ready.url; el.setAttribute('aria-label', song.name); el.play()?.catch?.(() => {}); }
    void openRoute(api, (inPane ? pagePath : viewPath)(song.path));
  };
  const next = () => { const song = songs[at + 1]; if (song) play(song); };
  const previous = () => { const song = at > 0 ? songs[at - 1] : null; if (song) play(song); };
  useSpaceKey(audio);
  useLockScreen({ name, folder: parentPath(path).split('/').filter(Boolean).pop(), cover, media: audio,
    previous: at > 0 ? previous : null, next: at >= 0 && at < songs.length - 1 ? next : null });

  return h('div', { style: { flex: 1, minHeight: 0, display: 'flex', flexDirection: 'column' } },
    h('div', { style: { flex: songs.length > 1 || editing ? 'none' : 1, display: 'flex', flexDirection: 'column', alignItems: 'center', justifyContent: 'center', gap: 12, padding: 20, textAlign: 'center' } },
      cover
        ? h('img', { src: cover, alt: '', 'data-testid': 'drive-cover', style: { width: 'min(220px, 50vw)', aspectRatio: '1', objectFit: 'cover', borderRadius: 12, boxShadow: '0 6px 24px rgba(0,0,0,.28)' } })
        : h(FileIcon, { name, size: 'lg' }),
      h('div', { style: { overflowWrap: 'anywhere', maxWidth: 520 } }, name),
      h(Bars, { audio }),
      h('audio', { ...player, ref: audio, onEnded: editing ? undefined : next, style: { width: '100%', maxWidth: 520 } }),   // the next song waits for the form
      !editing && canEditTags(name) ? h(Button, { variant: 'secondary', size: 'sm', icon: 'pencil', onClick: () => setEditing(path) }, api.i18n.t('tags.edit')) : null),
    editing ? h(TagEditor, { key: path, api, client, path, onClose: () => setEditing(null), onSaved: (made) => { setEdited({ path, bytes: made }); setEditing(null); onChanged?.(); } })
    : songs.length > 1 ? h('ul', { 'data-testid': 'drive-songs', 'aria-label': api.i18n.t('view.songs'), style: { flex: 1, minHeight: 0, overflow: 'auto', margin: 0, padding: 4, listStyle: 'none', borderTop: '1px solid var(--color-border)' } },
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
