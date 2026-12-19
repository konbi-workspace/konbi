// One <audio> element for as long as the plugin's frame lives, so an episode goes on while the
// page changes. The webmail's proxy has no stream: the episode is fetched in pieces and played
// once whole. Where it stopped is told to the server every few seconds.
export const PIECE = 8 * 1024 * 1024;
export const RATES = [1, 1.2, 1.5, 1.8, 0.8];
export const SLEEPS = [0, 15, 30, 60];                 // minutes; 0: off
const SAVE_MS = 10_000;

let el = null;
let api = null;
let client = null;
let url = null;
let loading = 0;
let saved = 0;
let sleeper = null;
let resume = null;        // where to start once the browser knows the sound; nothing is saved until then
let quiet = false;        // the sleep timer rang while an episode was loading: don't start it
const positions = new Map();   // episode id → { pos, done, when }: newer than the lists on screen
const empty = { episode: null, list: [], loading: null, failed: false, playing: false, at: 0, length: 0, rate: 1, sleep: 0 };
let state = empty;
const listeners = new Set();

export const playerState = () => state;
export function subscribe(listener) { listeners.add(listener); return () => { listeners.delete(listener); }; }
const set = (next) => { state = { ...state, ...next }; for (const l of listeners) l(); };

export function setPlayerHost(nextApi, nextClient) { api = nextApi; client = nextClient; }

export function element() {
  if (el) return el;
  el = document.createElement('audio');
  el.preload = 'metadata';
  el.style.display = 'none';
  el.setAttribute('data-testid', 'podcasts-audio');
  el.addEventListener('play', () => { set({ playing: true }); tell(); });
  el.addEventListener('pause', () => { set({ playing: false }); tell(); if (state.episode && !el.ended) save(false); });
  el.addEventListener('ended', onEnded);
  el.addEventListener('loadedmetadata', () => { if (resume !== null) { el.currentTime = resume; resume = null; } });
  el.addEventListener('error', () => { if (url) { drop(); set({ failed: true, playing: false }); } });
  el.addEventListener('durationchange', () => set({ length: Number.isFinite(el.duration) ? el.duration : 0 }));
  el.addEventListener('timeupdate', () => {
    if (Math.floor(el.currentTime) !== Math.floor(state.at)) set({ at: el.currentTime });
    if (!el.paused && Date.now() - saved > SAVE_MS) save(false);
  });
  document.body.appendChild(el);
  return el;
}

/** The webmail's app bar says what is playing. */
function tell() {
  const e = state.episode;
  if (!e) return;
  void Promise.resolve(api?.ui?.setPlayer?.({ page: 'podcasts', path: 'playing', title: `${e.title} — ${e.showTitle ?? ''}`.replace(/ — $/, ''), playing: state.playing, wave: [] })).catch(() => {});
}

function save(done) {
  const e = state.episode;
  if (!e || !client || !url || state.loading !== null || (resume !== null && !done)) return;
  saved = Date.now();
  const pos = done ? 0 : Math.floor(el.currentTime || 0);
  e.pos = pos; e.done = done || e.done;
  positions.set(e.id, { pos, done: e.done, when: saved });
  void client.heard(e.id, pos, done).catch(() => {});
}

function onEnded() {
  const i = state.list.findIndex((e) => e.id === state.episode?.id);
  save(true);
  const next = state.list[i + 1];
  if (i >= 0 && next) void play(next); else set({ playing: false });
}

/** Forgets the source, so that nothing of it can be heard or saved under another episode. */
function drop() {
  resume = null;
  if (el) { el.pause(); el.removeAttribute('src'); }
  if (url) { URL.revokeObjectURL(url); url = null; }
}

/** The lists read at `since` already hold what was saved before. */
export function forget(since) { for (const [id, p] of positions) if (p.when < since) positions.delete(id); }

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
  try {
    const chunks = [];
    let from = 0, total = Infinity, type = 'audio/mpeg';
    while (total === null || from < total) {
      let got;
      try { got = await client.audio(episode.id, from, from + PIECE - 1); }
      catch (error) { if (total === null && from && error.status === 416) break; throw error; }
      if (mine !== loading) return;                    // another episode was chosen meanwhile
      if (!got.bytes.byteLength) throw new Error('empty');
      total = got.total; type = got.type;
      chunks.push(got.bytes); from += got.bytes.byteLength;
      if (total === null && got.bytes.byteLength < PIECE) break;   // no size told: a short piece is the last
      set({ loading: total ? Math.round((from / total) * 100) : 0 });
    }
    if (mine !== loading) return;
    url = URL.createObjectURL(new Blob(chunks, { type }));
    el.src = url;
    el.playbackRate = state.rate;
    el.defaultPlaybackRate = state.rate;
    resume = episode.pos && !episode.done ? episode.pos : null;
    set({ loading: null });
    if (!quiet) el.play()?.catch?.(() => {});                      // a browser may refuse: the button is there
    tell();
  } catch {
    if (mine === loading) set({ loading: null, failed: true });
  }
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
  void Promise.resolve(api?.ui?.setPlayer?.(null)).catch(() => {});
  set({ ...empty, rate: state.rate });
}

/** For tests: as before the first episode. */
export function resetPlayer() { close(); el?.remove(); positions.clear(); el = null; api = null; client = null; state = empty; listeners.clear(); }
