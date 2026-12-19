// One <audio> element for as long as the plugin's frame lives, so an episode goes on while the
// page changes. The webmail's proxy has no stream: the episode is fetched in pieces and played
// from its first piece, then whole once all has come. Where it stopped is told to the server every few seconds.
export const PIECE = 8 * 1024 * 1024;
export const FIRST = 1024 * 1024;      // about a minute of sound: listening starts with it
export const RATES = [1, 1.2, 1.5, 1.8, 0.8];
export const SLEEPS = [0, 15, 30, 60];                 // minutes; 0: off
const SAVE_MS = 10_000;
const BANDS = [[1, 3], [3, 7], [7, 13], [13, 22], [22, 36]];   // as Drive's player
const WAVE_MS = 100;
const BEAT_MS = 2000;                                          // paused: the bar is told it is still there
let audio = null;          // { context, analyser }, once the browser lets an audio graph run
let connecting = false;
let beat = null;
let beatMs = 0;

let el = null;
let api = null;
let client = null;
let url = null;
let loading = 0;
let saved = 0;
let sleeper = null;
let resume = null;        // where to start once the browser knows the sound; nothing is saved until then
let partial = false;      // the source is only the start of the episode
let waiting = false;      // that start was heard to its end before the rest came
let quiet = false;        // the sleep timer rang while an episode was loading: don't start it
const positions = new Map();   // episode id → { pos, done, when }: newer than the lists on screen
const empty = { episode: null, list: [], loading: null, failed: false, playing: false, at: 0, length: 0, rate: 1, sleep: 0 };
let state = empty;
const listeners = new Set();

export const playerState = () => state;
export function subscribe(listener) { listeners.add(listener); return () => { listeners.delete(listener); }; }
const set = (next) => { state = { ...state, ...next }; for (const l of listeners) l(); };

export function setPlayerHost(nextApi, nextClient) { api = nextApi; client = nextClient; }

const leaving = () => { if (el && state.episode) save(false); };

export function element() {
  if (el) return el;
  el = document.createElement('audio');
  el.preload = 'metadata';
  el.style.display = 'none';
  el.setAttribute('data-testid', 'podcasts-audio');
  el.addEventListener('play', () => { set({ playing: true }); connect(); beating(); tell(); });
  el.addEventListener('pause', () => { set({ playing: false }); beating(); tell(); if (state.episode && !el.ended) save(false); });
  el.addEventListener('ended', onEnded);
  el.addEventListener('loadedmetadata', () => { if (resume !== null) { el.currentTime = resume; resume = null; } });
  el.addEventListener('error', () => {
    if (!url) return;
    if (partial) { drop(); set({ loading: 0, playing: false }); return; }   // this sound needs to be whole
    drop(); set({ failed: true, playing: false });
  });
  el.addEventListener('durationchange', () => set({ length: Number.isFinite(el.duration) ? el.duration : 0 }));
  el.addEventListener('timeupdate', () => {
    if (Math.floor(el.currentTime) !== Math.floor(state.at)) set({ at: el.currentTime });
    if (!el.paused && Date.now() - saved > SAVE_MS) save(false);
  });
  document.body.appendChild(el);
  // Leaving or reloading the page: the last seconds are kept too.
  window.addEventListener('pagehide', leaving);
  return el;
}

function wave() {
  if (!audio || !el || el.paused) return [];
  const bins = new Uint8Array(audio.analyser.frequencyBinCount);
  audio.analyser.getByteFrequencyData(bins);
  return BANDS.map(([from, to]) => Math.round((Math.max(0, ...bins.slice(from, to)) / 255) * 100) / 100);
}

/** The webmail's app bar says what is playing, and draws its small equalizer. */
function tell() {
  const e = state.episode;
  if (!e || !api?.ui?.setPlayer) return;
  // The answer is 'pause' after a press on the app bar's bars.
  void Promise.resolve(api.ui.setPlayer({ page: 'podcasts', path: 'playing', title: `${e.title} — ${e.showTitle ?? ''}`.replace(/ — $/, ''), playing: state.playing, wave: wave() }))
    .then((asked) => { if (asked === 'pause') el?.pause(); }).catch(() => {});
}

function beating() {
  const ms = !state.episode ? 0 : state.playing && audio ? WAVE_MS : BEAT_MS;
  if (ms === beatMs) return;
  clearInterval(beat);
  beatMs = ms;
  beat = ms ? setInterval(tell, ms) : null;
}

/** The sound goes through an audio graph, for the bars, only once the browser lets it run: a
 *  suspended graph would make the episode silent. */
function connect() {
  if (audio) { void audio.context.resume?.()?.catch?.(() => {}); return; }
  const Context = typeof window !== 'undefined' ? window.AudioContext || window.webkitAudioContext : null;
  if (!Context || connecting || window.matchMedia?.('(prefers-reduced-motion: reduce)').matches) return;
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

function save(done) {
  const e = state.episode;
  if (!e || !client || !url || state.loading !== null || (resume !== null && !done)) return;
  saved = Date.now();
  if (!partial && state.length > 120 && state.length - el.currentTime < 30) done = true;   // only the credits left
  const pos = done ? 0 : Math.floor(el.currentTime || 0);
  e.pos = pos; e.done = done || e.done;
  positions.set(e.id, { pos, done: e.done, when: saved });
  void client.heard(e.id, pos, done).catch(() => {});
}

function onEnded() {
  if (partial) { waiting = true; return; }
  const i = state.list.findIndex((e) => e.id === state.episode?.id);
  save(true);
  const next = state.list[i + 1];
  if (i >= 0 && next) void play(next); else set({ playing: false });
}

/** Forgets the source, so that nothing of it can be heard or saved under another episode. */
function drop() {
  resume = null; partial = false; waiting = false;
  if (el) { el.pause(); el.removeAttribute('src'); }
  if (url) { URL.revokeObjectURL(url); url = null; }
}

/** The lists read at `since` already hold what was saved before. */
export function forget(since) { for (const [id, p] of positions) if (p.when < since) positions.delete(id); }

/** Marks an episode heard, or not heard: it starts over next time. */
export async function mark(episode, done) {
  if (state.episode?.id === episode.id) {             // stopped first, or its next save would undo this
    loading += 1;
    drop();
    set({ ...empty, rate: state.rate });
    beating();
    void Promise.resolve(api?.ui?.setPlayer?.(null)).catch(() => {});
  }
  positions.set(episode.id, { pos: 0, done, when: Date.now() });
  await client.heard(episode.id, 0, done);
}

/** Plays `episode` ({id, title, showTitle, pos, done}); those after it in `list` follow. */
export async function play(episode, list = state.list) {
  if (state.episode?.id === episode.id && url && state.loading === null && !state.failed) { toggle(); return; }
  const mine = ++loading;
  if (state.episode && el && !el.paused) save(false);
  element();
  drop();
  quiet = false;
  const known = positions.get(episode.id);
  if (known) episode = { ...episode, pos: known.pos, done: known.done };
  set({ episode, list, loading: 0, failed: false, playing: false, at: episode.done ? 0 : episode.pos || 0, length: episode.duration || 0 });
  const start = episode.pos && !episode.done ? episode.pos : null;
  try {
    const chunks = [];
    let from = 0, total = null, type = 'audio/mpeg';
    while (total === null || from < total) {
      const size = from ? PIECE : FIRST;
      let got;
      try { got = await client.audio(episode.id, from, from + size - 1); }
      catch (error) { if (total === null && from && error.status === 416) break; throw error; }
      if (mine !== loading) return;                    // another episode was chosen meanwhile
      if (!got.bytes.byteLength) throw new Error('empty');
      total = got.total; type = got.type;
      chunks.push(got.bytes); from += got.bytes.byteLength;
      if (total === null ? got.bytes.byteLength < size : from >= total) break;   // no size told: a short piece is the last
      // Listening starts with the first piece; not when resuming, which may be further on.
      if (chunks.length === 1 && start === null) { load(chunks, type, null); partial = true; set({ loading: null }); begin(); }
      else if (!url) set({ loading: total ? Math.round((from / total) * 100) : 0 });
    }
    if (partial) {                                     // the whole takes the place of the start, where it stands
      const on = !el.paused || waiting;
      const here = resume ?? el.currentTime;
      drop();
      load(chunks, type, here || null);
      if (on) el.play()?.catch?.(() => {});
    } else {
      load(chunks, type, start);
      set({ loading: null });
      begin();
    }
  } catch {
    if (mine === loading) set({ loading: null, failed: true });
  }
}

function load(chunks, type, at) {
  if (url) URL.revokeObjectURL(url);
  url = URL.createObjectURL(new Blob(chunks, { type }));
  el.src = url;
  el.playbackRate = state.rate;
  el.defaultPlaybackRate = state.rate;
  resume = at;
}

function begin() {
  if (!quiet) el.play()?.catch?.(() => {});            // a browser may refuse: the button is there
  tell();
}

export function toggle() {
  if (state.failed && state.episode) { void play(state.episode); return; }
  if (!el || !url) return;
  if (el.paused) el.play()?.catch?.(() => {}); else el.pause();
}

export function seek(seconds) {
  if (!el || !url) return;
  resume = null;
  el.currentTime = Math.max(0, Math.min(seconds, state.length || seconds));
  set({ at: el.currentTime });
}
export const skip = (by) => seek((el?.currentTime || 0) + by);

export function nextRate() {
  const rate = RATES[(RATES.indexOf(state.rate) + 1) % RATES.length];
  if (el) { el.playbackRate = rate; el.defaultPlaybackRate = rate; }
  set({ rate });
}

export function nextSleep() {
  const sleep = SLEEPS[(SLEEPS.indexOf(state.sleep) + 1) % SLEEPS.length];
  clearTimeout(sleeper);
  if (sleep) sleeper = setTimeout(() => { quiet = state.loading !== null; el?.pause(); set({ sleep: 0 }); }, sleep * 60_000);
  set({ sleep });
}

export function close() {
  loading += 1;
  clearTimeout(sleeper);
  if (state.episode && el && !el.paused) save(false);
  drop();
  set({ ...empty, rate: state.rate });
  beating();
  void Promise.resolve(api?.ui?.setPlayer?.(null)).catch(() => {});
}

/** For tests: as before the first episode. */
export function resetPlayer() { close(); el?.remove(); window.removeEventListener('pagehide', leaving); positions.clear(); el = null; audio?.context.close?.(); audio = null; connecting = false; api = null; client = null; state = empty; listeners.clear(); }
