// Drive's sound player (SPEC F41): one <audio> element for as long as the plugin's frame
// lives. The preview takes it into itself while a song is on screen and gives it back after,
// so the music goes on through folders and, the page being kept loaded, in the webmail's
// other apps. This module goes on to the next song, tells the lock screen, the webmail's app
// bar (five small bars) and, with the person's say-so, their status (F40).

import { CACHE_EACH } from './cache.js';
import { coverBlob } from './cover.js';
import { readTags } from './id3.js';
import { imageKey as songKey } from './image-urls.js';
import { parentPath } from './paths.js';
import { pagePath, PAGE_ID } from './routes.js';
import { forgetSongs, hold as holdUrl, keepSong, peekSong } from './song-urls.js';

// The app bar's bars: five bands of the sound's spectrum, low to high (of 64 bins).
const BANDS = [[1, 3], [3, 7], [7, 13], [13, 22], [22, 36]];
const WAVE_MS = 100;
const BEAT_MS = 2000;                                   // paused: the bar is told it is still there
const QUIET = 1500;                                     // a pause this short (between two songs) says nothing
const KEY = 'share-song';

let el = null;
let api = null;
let state = fresh();
const listeners = new Set();
let beat = null;
let beatMs = 0;
let audio = null;                                       // {context, analyser}
let connecting = false;
let stopping = null;                                    // the status, about to be put back

function fresh() {
  return { path: null, name: '', bytes: null, client: null, songs: [], trail: new Set(), held: false, active: true, share: false, offered: false, cover: null };
}

export const playerState = () => state;
export function subscribe(listener) { listeners.add(listener); return () => { listeners.delete(listener); }; }
const changed = () => { for (const l of listeners) l(); };

/** "Title — Artist" from the file's tags, else its name. */
export function songTitle(name, bytes) {
  let tags = null;
  try { tags = bytes && /\.mp3$/i.test(name) ? readTags(bytes) : null; } catch { /* the name does */ }
  return tags?.title ? [tags.title, tags.artist].filter(Boolean).join(' — ') : name.replace(/\.[^.]+$/, '');
}

export function element() {
  if (el) return el;
  el = document.createElement('audio');
  el.preload = 'metadata';
  el.setAttribute('data-testid', 'drive-audio');
  el.addEventListener('play', onPlay);
  el.addEventListener('pause', onStop);
  el.addEventListener('ended', onEnded);
  park();
  return el;
}

/** Out of every view: in the frame's body, unseen. */
function park() { el.style.display = 'none'; el.controls = false; document.body.appendChild(el); }

/** Into `container`, with the browser's controls; returns what gives it back. */
export function attach(container) {
  const e = element();
  e.controls = true;
  Object.assign(e.style, { display: '', width: '100%', maxWidth: '520px' });
  container.appendChild(e);                             // a move, in one go: playing goes on
  return () => { if (e.parentNode === container) park(); };
}

export function setPlayerApi(next) {
  if (api === next) return;
  api = next;
  if (!api) return;
  void (async () => {
    try {
      const [heard, kept] = await Promise.all([api.ui.setNowPlaying?.(), api.storage.get(KEY)]);
      state.offered = heard === true;
      state.share = heard === true && kept === true;
      changed();
      if (state.share && el && !el.paused) say(title());
    } catch { /* no status here */ }
  })();
}

const title = () => songTitle(state.name, state.bytes);
const say = (text) => Promise.resolve(api?.ui.setNowPlaying?.(text)).catch(() => {});

export function setShare(on) {
  state.share = on;
  void Promise.resolve(api?.storage.set(KEY, on)).catch(() => {});
  clearTimeout(stopping);
  if (!on) void say(null); else if (el && !el.paused) void say(title());
  changed();
}

/** The song's bytes were saved again (its tags edited): the title and cover follow. */
export function setBytes(path, bytes) {
  if (path !== state.path) return;
  state.bytes = bytes;
  lockScreen();
  if (state.share && el && !el.paused) void say(title());
  tell();
}

// The webmail's app bar. A webmail from before konbi51 has no setPlayer: nothing is told.
function wave() {
  if (!audio || !el || el.paused) return [];
  const bins = new Uint8Array(audio.analyser.frequencyBinCount);
  audio.analyser.getByteFrequencyData(bins);
  return BANDS.map(([from, to]) => Math.round((Math.max(0, ...bins.slice(from, to)) / 255) * 100) / 100);
}

function tell() {
  if (!api?.ui.setPlayer || !state.path) return;
  // The answer is 'pause' after a click on the app bar's bars (konbi70).
  void Promise.resolve(api.ui.setPlayer({ page: PAGE_ID, path: pagePath(state.path), title: title(), playing: !!el && !el.paused, wave: wave() }))
    .then((asked) => { if (asked === 'pause') el?.pause(); }).catch(() => {});
}

function beating() {
  const ms = !state.path ? 0 : el && !el.paused && audio ? WAVE_MS : BEAT_MS;
  if (ms === beatMs) return;
  clearInterval(beat);
  beatMs = ms;
  beat = ms ? setInterval(tell, ms) : null;
}

/** The sound goes through an audio graph, for the bars and the oscilloscope, only once the
 *  browser lets it run (a suspended graph would make the song silent). Resolves the analyser or null. */
export function connect() {
  if (audio) { void audio.context.resume?.()?.catch?.(() => {}); return Promise.resolve(audio.analyser); }
  const Context = typeof window !== 'undefined' ? window.AudioContext || window.webkitAudioContext : null;
  if (!Context || connecting || (typeof matchMedia === 'function' && matchMedia('(prefers-reduced-motion: reduce)').matches)) return Promise.resolve(null);
  connecting = true;
  const context = new Context();
  return Promise.resolve(context.resume()).then(() => {
    connecting = false;
    if (context.state !== 'running') { context.close?.(); return null; }
    const source = context.createMediaElementSource(element());
    const analyser = context.createAnalyser();
    analyser.fftSize = 128; analyser.smoothingTimeConstant = 0.75;
    source.connect(analyser); analyser.connect(context.destination);
    audio = { context, analyser };
    beating();
    return analyser;
  }, () => { connecting = false; return null; });
}
export const analyser = () => audio?.analyser ?? null;

function onPlay() {
  clearTimeout(stopping);
  if (state.share) void say(title());
  void connect();
  beating();
  tell();
}

function onStop() {
  beating();
  tell();
  if (!state.share) return;
  clearTimeout(stopping);
  stopping = setTimeout(() => void say(null), QUIET);
}

function onEnded() {
  onStop();
  if (!state.held) void step(1);                        // the next song waits for an open form
}

export function hold(held) { state.held = held; }
export function setActive(active) { if (state.active !== active) { state.active = active; changed(); } }

const at = () => state.songs.findIndex((s) => s.path === state.path);
export const hasStep = (by) => { const i = at(); return i >= 0 && !!state.songs[i + by]; };

function source(url) { holdUrl(url); element().src = url; }

function now(path, name, bytes) {
  state.path = path; state.name = name; state.bytes = bytes;
  element().setAttribute('aria-label', name);
  lockScreen();
  changed();
  if (state.share && !el.paused) void say(title());
  beating();
  tell();
}

/**
 * A song put on screen. `auto`: start it. Already the one loaded: nothing is touched. One the
 * player has gone past by itself (the page still shows it): neither, the page follows.
 */
export function open({ client, path, name, url, bytes, auto }) {
  state.client = client;
  if (path === state.path) { state.trail = new Set(); if (auto && el.paused && !el.ended) el.play()?.catch?.(() => {}); return; }
  if (state.trail.has(path)) return;
  state.trail = new Set();
  element().autoplay = auto;
  source(url);
  now(path, name, bytes);
}

/** The folder's songs, in order. */
export function setSongs(songs) {
  if (!songs.some((s) => s.path === state.path)) return;
  state.songs = songs;
  lockScreen();
  changed();
  void ahead();
}

/** Plays a song of the list: at once when it was fetched ahead, else once it is read. */
export async function playSong(song) {
  if (!song) return false;
  const key = songKey(song);
  let ready = peekSong(key);
  if (!ready) {
    const from = state.path;
    try { ready = keepSong(key, song, await state.client.read(song)); } catch { return false; }
    if (state.path !== from) return false;              // another was chosen meanwhile
  }
  state.trail.add(state.path);
  state.trail.delete(song.path);
  element().autoplay = true;
  source(ready.url);
  now(song.path, song.name, ready.bytes);
  el.play()?.catch?.(() => {});                         // a browser may refuse: the player's button is there
  void ahead();
  return true;
}

export function step(by) { const i = at(); return i < 0 ? Promise.resolve(false) : playSong(state.songs[i + by]); }

/** The next two songs and the one before are fetched, one after the other (F39). */
let fetching = 0;
async function ahead() {
  const i = at(), run = ++fetching;
  if (i < 0 || !state.client) return;
  const { songs, client } = state;
  for (const song of [songs[i + 1], songs[i + 2], songs[i - 1]]) {
    if (run !== fetching || !song || song.size > CACHE_EACH || peekSong(songKey(song))) continue;
    try { const got = await client.read(song); if (run === fetching) keepSong(songKey(song), song, got); } catch { /* it is fetched when its turn comes */ }
  }
}

/** What the lock screen and headphones show and do (Media Session). */
function lockScreen() {
  const session = typeof navigator !== 'undefined' ? navigator.mediaSession : null;
  if (!session || !state.path) return;
  const blob = state.bytes ? coverBlob(state.bytes) : null;
  if (state.cover) { URL.revokeObjectURL(state.cover); state.cover = null; }
  if (blob) state.cover = URL.createObjectURL(blob);
  try {
    session.metadata = new MediaMetadata({ title: state.name.replace(/\.[^.]+$/, ''), artist: parentPath(state.path).split('/').filter(Boolean).pop() || '', artwork: state.cover ? [{ src: state.cover }] : [] });
  } catch { /* not supported */ }
  const set = (action, fn) => { try { session.setActionHandler(action, fn); } catch { /* not supported */ } };
  set('play', () => el?.play()?.catch?.(() => {}));
  set('pause', () => el?.pause());
  set('previoustrack', hasStep(-1) ? () => void step(-1) : null);
  set('nexttrack', hasStep(1) ? () => void step(1) : null);
}

/** Stops and forgets the song: the app bar and the status are given back. */
export function close() {
  clearTimeout(stopping);
  if (el) { el.pause(); el.removeAttribute('src'); park(); }
  if (state.cover) URL.revokeObjectURL(state.cover);
  if (state.share) void say(null);
  void Promise.resolve(api?.ui.setPlayer?.(null)).catch(() => {});
  const { offered, share, active } = state;
  state = { ...fresh(), offered, share, active };
  beating();
  forgetSongs();
  changed();
}

/** For tests: as before the first song. */
export function resetPlayer() {
  close();
  el?.remove(); el = null; api = null; audio = null; connecting = false;
  state = fresh();
}
