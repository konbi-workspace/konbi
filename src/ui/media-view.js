// Sound and video in Drive's preview (SPEC F29): the browser's own player on the file's
// bytes, and under a song the folder's other songs. A sound or video starts when its file is
// opened (a browser may refuse: the player's own button is there); choosing a song in that
// list plays it, and so does the end of the one before. Space pauses and plays; the phone's lock
// screen and headphones get the title, the cover and play / pause / previous / next (Media Session).
// Going through files with the arrow keys does not start each one (F36). Under a song: its cover when the file
// holds one, and bars that follow the sound (Web Audio, no library; SPEC F35).

import { createElement as h, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { Button, FileIcon } from '@plugin-host/ui';
import { coverBlob } from '../lib/cover.js';
import { byTrack, headTags, songInfo, trackNumber } from '../lib/song-info.js';
import * as music from '../lib/player.js';
import { getApi } from '../lib/host.js';
import { parentPath } from '../lib/paths.js';
import { previewKind } from '../lib/preview.js';
import { openRoute, pagePath, viewPath } from '../lib/routes.js';
import { sortList } from '../lib/sort.js';
import { useSort } from './use-sort.js';
import { canEditTags, TagEditor } from './tag-editor.js';
import { PlayerButton } from './song-bar.js';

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
    h('video', { ...player, ref: video, playsInline: true, onPlay: () => music.element().pause(), style: { width: '100%', height: '100%', minHeight: 0, objectFit: 'contain' } }));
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

/** The tags of the list's songs, one file's start after the other (kept for the next visit). */
const heads = new Map();
const headKey = (song) => `${song.path}\n${song.modified}\n${song.size}`;
function useListTags(client, songs) {
  const [, again] = useState(0);
  const [done, setDone] = useState(null);             // the list whose songs were all tried
  useEffect(() => {
    let live = true;
    void (async () => {
      for (const song of songs) {
        if (!live) return;
        if (!/\.mp3$/i.test(song.name) || heads.has(headKey(song))) continue;
        let tags = {};
        try { tags = await headTags(client, song); } catch { continue; }   // asked again next time
        heads.set(headKey(song), tags);
        if (live) again((n) => n + 1);
      }
      if (live) setDone(songs);
    })();
    return () => { live = false; };
  }, [client, songs]);
  return { tagsOf: (song) => heads.get(headKey(song)), ready: done === songs };
}

const BARS = 32;

/** Bars that follow the sound; nothing moves while paused. */
function Bars() {
  const canvas = useRef(null);
  useEffect(() => {
    const el = music.element();
    const g = canvas.current?.getContext?.('2d');
    if (!g) return undefined;
    let frame = 0, level = new Array(BARS).fill(0);
    const bins = new Uint8Array(64);
    const draw = () => {
      frame = 0;
      const c = canvas.current;
      if (!c) return;
      const ratio = window.devicePixelRatio || 1, w = Math.max(1, Math.round(c.clientWidth * ratio)), h = Math.max(1, Math.round(c.clientHeight * ratio));
      if (c.width !== w || c.height !== h) { c.width = w; c.height = h; }
      const analyser = music.analyser();
      const playing = !el.paused && !el.ended && analyser;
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
    const onPlay = () => { void music.connect().then(start); start(); };
    el.addEventListener('play', onPlay); el.addEventListener('pause', start); el.addEventListener('ended', start);
    if (!el.paused) onPlay(); else draw();
    return () => {
      el.removeEventListener('play', onPlay); el.removeEventListener('pause', start); el.removeEventListener('ended', start);
      if (frame) cancelAnimationFrame(frame);
    };
  }, []);
  return h('canvas', { ref: canvas, 'data-testid': 'drive-bars', 'aria-hidden': 'true', style: { width: '100%', maxWidth: 520, height: 56, color: 'var(--color-primary)' } });
}

/** Redraws on the player's changes. */
function usePlayer() {
  const [, again] = useState(0);
  useEffect(() => music.subscribe(() => again((n) => n + 1)), []);
  return music.playerState();
}

// The player's own element, taken into the page while the song is on screen (lib/player.js).
function SongView({ api, client, path, name, url, player, bytes, inPane, onChanged }) {
  const folder = useSongs(api, client, path);
  const state = usePlayer();
  const audio = useRef(music.element());
  const slot = useRef(null);
  const current = useRef(null);
  const [edited, setEdited] = useState(null);           // {path, bytes}: the file as saved from the form
  const held = edited?.path === path ? edited.bytes : bytes;
  const cover = useCover(held);
  const info = songInfo(name, held);
  const { tagsOf, ready } = useListTags(client, folder);
  // By track number once every song's tags are in, so that the list moves once.
  const songs = useMemo(() => (ready ? byTrack(folder, tagsOf) : folder), [folder, ready]);
  const [editingPath, setEditing] = useState(null);     // the song whose info is being edited (F38)
  const editing = editingPath === path;
  useLayoutEffect(() => music.attach(slot.current), []);
  useLayoutEffect(() => {
    music.setPlayerApi(getApi() ?? api);
    music.open({ client, path, name, url, bytes, auto: !afterArrow() });
  }, [path, url]);
  useEffect(() => { audio.current.onerror = () => player.onError?.(); return () => { audio.current.onerror = null; }; }, [player.onError]);
  useEffect(() => { music.hold(editing); return () => music.hold(false); }, [editing]);
  useEffect(() => { music.setSongs(songs); }, [songs, state.path]);
  useEffect(() => { current.current?.scrollIntoView?.({ block: 'nearest' }); }, [songs, path]);
  // A song of the list: "Title — Artist", else the file's name. The open one is read whole.
  const label = (song) => {
    const tags = song.path === path ? info : tagsOf(song);
    return tags?.title && (song.path !== path || tags.title !== name.replace(/\.[^.]+$/, '')) ? [tags.title, tags.artist].filter(Boolean).join(' — ') : song.name;
  };
  const at = songs.findIndex((s) => s.path === path);
  const route = (to) => void openRoute(api, (inPane ? pagePath : viewPath)(to));
  // The player went on by itself: the page follows, while it is the one on screen.
  useEffect(() => {
    if (state.active && state.path && state.path !== path && state.trail.has(path)) route(state.path);
  }, [state.path, state.active, path]);
  const play = async (song) => {
    if (song.path === state.path) { audio.current.play()?.catch?.(() => {}); if (song.path !== path) route(song.path); return; }
    if (await music.playSong(song)) { route(song.path); return; }
    route(song.path);                                   // it could not be read: its page says why
  };
  useSpaceKey(audio);

  return h('div', { style: { flex: 1, minHeight: 0, display: 'flex', flexDirection: 'column' } },
    h('div', { style: { flex: songs.length > 1 || editing ? 'none' : 1, display: 'flex', flexDirection: 'column', alignItems: 'center', justifyContent: 'center', gap: 12, padding: 20, textAlign: 'center' } },
      cover
        ? h('img', { src: cover, alt: '', 'data-testid': 'drive-cover', style: { width: 'min(220px, 50vw)', aspectRatio: '1', objectFit: 'cover', borderRadius: 12, boxShadow: '0 6px 24px rgba(0,0,0,.28)' } })
        : h(FileIcon, { name, size: 'lg' }),
      h(Bars),
      h('div', { style: { width: '100%', maxWidth: 660, display: 'flex', alignItems: 'center', gap: 4 } },
        h(PlayerButton, { kind: 'previous', label: api.i18n.t('player.previous'), disabled: at < 1, onClick: () => void play(songs[at - 1]) }),
        h('div', { ref: slot, style: { flex: 1, minWidth: 0, display: 'flex', justifyContent: 'center' } }),
        h(PlayerButton, { kind: 'next', label: api.i18n.t('player.next'), disabled: at < 0 || at >= songs.length - 1, onClick: () => void play(songs[at + 1]) }),
        h(PlayerButton, { kind: 'stop', label: api.i18n.t('player.stop'), onClick: () => { music.close(); void openRoute(api, pagePath(parentPath(path))); } })),
      !editing ? h('div', { style: { display: 'flex', flexWrap: 'wrap', gap: 8, justifyContent: 'center' } },
        canEditTags(name) ? h(Button, { variant: 'secondary', size: 'sm', icon: 'pencil', onClick: () => setEditing(path) }, api.i18n.t('tags.edit')) : null,
        state.offered ? h(Button, { variant: state.share ? 'primary' : 'secondary', size: 'sm', icon: state.share ? 'check' : 'mood-smile', 'aria-pressed': state.share, onClick: () => music.setShare(!state.share) }, api.i18n.t(state.share ? 'share.songOn' : 'share.song')) : null) : null),
    editing ? h(TagEditor, { key: path, api, client, path, onClose: () => setEditing(null), onSaved: (made) => { setEdited({ path, bytes: made }); music.setBytes(path, made); setEditing(null); onChanged?.(); } })
    : songs.length > 1 ? h('ul', { 'data-testid': 'drive-songs', 'aria-label': api.i18n.t('view.songs'), style: { flex: 1, minHeight: 0, overflow: 'auto', margin: 0, padding: 4, listStyle: 'none', borderTop: '1px solid var(--color-border)' } },
      songs.map((song) => {
        const on = song.path === path;
        return h('li', { key: song.path, ref: on ? current : null },
          h('button', { type: 'button', 'aria-current': on ? 'true' : undefined, onClick: () => void play(song),
            style: { display: 'flex', alignItems: 'center', gap: 8, width: '100%', minHeight: 36, padding: '6px 10px', border: 0, borderRadius: 6, cursor: 'pointer', textAlign: 'start', font: 'inherit', color: 'inherit',
              background: on ? 'color-mix(in srgb, var(--color-primary) 14%, transparent)' : 'transparent', fontWeight: on ? 600 : 400 } },
            trackNumber(tagsOf(song)) ? h('span', { 'data-testid': 'drive-track', style: { width: 20, flex: '0 0 20px', textAlign: 'end', color: 'var(--color-muted-foreground)', fontVariantNumeric: 'tabular-nums' } }, String(trackNumber(tagsOf(song))).padStart(2, '0')) : h(FileIcon, { name: song.name, size: 'sm' }),
            h('span', { title: song.name, style: { minWidth: 0, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' } }, label(song))));
      })) : null);
}
