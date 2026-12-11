// Feed's podcast player: one <audio> element for as long as the plugin's frame lives. The page
// takes it into itself while podcasts are on screen and gives it back after, so the episode goes
// on in the webmail's other apps (the page is kept loaded). The episode is fetched in pieces
// (the webmail's proxy has no stream), played once whole, and where it stopped is told to the
// server every few seconds. The app bar gets five small bars (api.ui.setPlayer).

export const PIECE = 8 * 1024 * 1024;
const SAVE_MS = 10_000;
const WAVE_MS = 100;
const BEAT_MS = 2000;
const BANDS = [[1, 3], [3, 7], [7, 13], [13, 22], [22, 36]];

let el = null;
let api = null;
let client = null;
let url = null;
let audio = null;
let connecting = false;
let timer = null;
let timerMs = 0;
let saved = 0;
let loading = 0;                                        // which load is the current one
let state = { episode: null, list: [], loading: null, failed: false };
const listeners = new Set();

export const playerState = () => state;
export function subscribe(listener) { listeners.add(listener); return () => { listeners.delete(listener); }; }
const set = (next) => { state = { ...state, ...next }; for (const l of listeners) l(); };

export function element() {
  if (el) return el;
  el = document.createElement('audio');
  el.preload = 'metadata';
  el.setAttribute('data-testid', 'feed-audio');
  el.addEventListener('play', onPlay);
  el.addEventListener('pause', onPause);
  el.addEventListener('ended', onEnded);
  park();
  return el;
}

function park() { el.style.display = 'none'; el.controls = false; document.body.appendChild(el); }

/** Into `container`, with the browser's controls; returns what gives it back. */
export function attach(container) {
  const e = element();
  e.controls = true;
  Object.assign(e.style, { display: '', width: '100%' });
  container.appendChild(e);                             // a move, in one go: playing goes on
  return () => { if (e.parentNode === container) park(); };
}

function wave() {
  if (!audio || !el || el.paused) return [];
  const bins = new Uint8Array(audio.analyser.frequencyBinCount);
  audio.analyser.getByteFrequencyData(bins);
  return BANDS.map(([from, to]) => Math.round((Math.max(0, ...bins.slice(from, to)) / 255) * 100) / 100);
}

function tell() {
  const episode = state.episode;
  if (!api?.ui?.setPlayer || !episode) return;
  void Promise.resolve(api.ui.setPlayer({ page: 'news', path: 'podcasts', title: `${episode.title} — ${episode.showTitle ?? ''}`.replace(/ — $/, ''), playing: !!el && !el.paused, wave: wave() })).catch(() => {});
}

function beating() {
  const ms = !state.episode ? 0 : el && !el.paused && audio ? WAVE_MS : BEAT_MS;
  if (ms === timerMs) return;
  clearInterval(timer);
  timerMs = ms;
  timer = ms ? setInterval(() => { tell(); if (el && !el.paused && Date.now() - saved > SAVE_MS) save(false); }, ms) : null;
}

function connect() {
  if (audio) { void audio.context.resume?.()?.catch?.(() => {}); return; }
  const Context = typeof window !== 'undefined' ? window.AudioContext || window.webkitAudioContext : null;
  if (!Context || connecting || (typeof matchMedia === 'function' && matchMedia('(prefers-reduced-motion: reduce)').matches)) return;
  connecting = true;
  const context = new Context();
  void Promise.resolve(context.resume()).then(() => {
    connecting = false;
    if (context.state !== 'running') { context.close?.(); return; }
    const source = context.createMediaElementSource(element());
    const analyser = context.createAnalyser();
    analyser.fftSize = 128; analyser.smoothingTimeConstant = 0.75;
    source.connect(analyser); analyser.connect(context.destination);
    audio = { context, analyser };
    beating();
  }, () => { connecting = false; });
}

/** Where the episode is, told to the server. `done`: heard to the end. */
function save(done) {
  const episode = state.episode;
  if (!episode || !client) return;
  saved = Date.now();
  const pos = done ? 0 : Math.floor(el.currentTime || 0);
  episode.pos = pos; episode.done = done || episode.done;
  void client.heard(episode.id, pos, done).catch(() => {});
}

function onPlay() { connect(); beating(); tell(); set({}); }
function onPause() { beating(); tell(); if (state.episode && !el.ended) save(false); set({}); }
function onEnded() {
  const i = state.list.findIndex((e) => e.id === state.episode?.id);
  save(true);
  const next = state.list[i + 1];
  if (i >= 0 && next) void play(next); else set({});
}

/** The whole sound, in pieces: a Blob; `onProgress(done, total)`. */
async function fetchAll(id, onProgress, current) {
  const chunks = [];
  let from = 0, total = Infinity, type = 'audio/mpeg';
  while (from < total) {
    if (current !== loading) return null;               // another episode was chosen meanwhile
    const got = await client.audio(id, from, from + PIECE - 1);
    if (!got.bytes.byteLength) throw new Error('empty');
    total = got.total; type = got.type;
    chunks.push(got.bytes); from += got.bytes.byteLength;
    onProgress(from, total);
  }
  return new Blob(chunks, { type });
}

/**
 * Plays `episode` ({id, title, showTitle, pos, done}); the ones after it in `list` follow.
 * Resumes where it was left, unless it was heard to the end.
 */
export async function play(episode, list = state.list) {
  if (state.episode?.id === episode.id && url && el?.src) { if (el.paused) void el.play()?.catch?.(() => {}); return; }
  const mine = ++loading;
  if (state.episode && el && !el.paused) save(false);
  element().pause();
  set({ episode, list, loading: 0, failed: false });
  try {
    const blob = await fetchAll(episode.id, (done, total) => set({ loading: Math.round((done / total) * 100) }), mine);
    if (!blob || mine !== loading) return;
    if (url) URL.revokeObjectURL(url);
    url = URL.createObjectURL(blob);
    el.src = url;
    el.autoplay = true;
    el.currentTime = 0;
    if (episode.pos && !episode.done) el.addEventListener('loadedmetadata', () => { el.currentTime = episode.pos; }, { once: true });
    set({ loading: null });
    el.play()?.catch?.(() => {});                       // a browser may refuse: the player's own button is there
    beating(); tell();
  } catch {
    if (mine === loading) set({ loading: null, failed: true });
  }
}

export function setApi(nextApi, nextClient) { api = nextApi; client = nextClient; }

/** Stops, forgets the episode and takes the bars out of the app bar. */
export function close() {
  loading += 1;
  if (state.episode && el && !el.paused) save(false);
  if (el) { el.pause(); el.removeAttribute('src'); park(); }
  if (url) { URL.revokeObjectURL(url); url = null; }
  void Promise.resolve(api?.ui?.setPlayer?.(null)).catch(() => {});
  state = { episode: null, list: [], loading: null, failed: false };
  beating();
  for (const l of listeners) l();
}

/** For tests: as before the first episode. */
export function resetPlayer() {
  close();
  el?.remove(); el = null; api = null; client = null; audio = null; connecting = false;
}
