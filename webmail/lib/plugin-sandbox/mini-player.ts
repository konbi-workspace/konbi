// konbi: what a plugin is playing (Drive's music), for the oscilloscope that takes the
// notification bell's place in the app bar. The plugin keeps playing in its page's frame,
// kept loaded (kept-pages.ts), and says what to draw with `api.ui.setPlayer`.

export interface MiniPlayerState {
  pluginId: string;
  /** The plugin page that plays, and where in it: a click goes there. */
  page: string;
  path: string;
  title: string;
  playing: boolean;
  /** The sound's level now in a few bands, low to high, 0..1. */
  wave: number[];
}

/** A player not heard from for this long is gone, if its page's frame is gone too. A
 *  browser slows an idle tab's timers down to one a minute: silence alone says nothing. */
export const PLAYER_TIMEOUT_MS = 6000;

let state: MiniPlayerState | null = null;
let timer: ReturnType<typeof setTimeout> | null = null;
const listeners = new Set<() => void>();
/** The plugin asked to pause, until it says it did: the answer to its next setPlayer. */
let pausing: string | null = null;

function set(next: MiniPlayerState | null): void {
  state = next;
  for (const l of listeners) l();
}

function expire(): void {
  if (!state) return;
  if (typeof document !== 'undefined' && document.querySelector(`[data-plugin-page^="${CSS.escape(state.pluginId)}/"]`)) {
    timer = setTimeout(expire, PLAYER_TIMEOUT_MS);
    return;
  }
  set(null);
}

export function miniPlayer(): MiniPlayerState | null { return state; }
export function subscribeMiniPlayer(listener: () => void): () => void {
  listeners.add(listener);
  return () => { listeners.delete(listener); };
}

/** A click on the bars stops the sound. It lives in the plugin's frame, which hears of it
 *  as the answer to what it says next (ten times a second while it plays). */
export function pauseMiniPlayer(): void {
  if (state?.playing) pausing = state.pluginId;
}

/** `value`: what plays, or null: nothing is loaded any more. Answers 'pause' when asked to. */
export function setMiniPlayer(pluginId: string, value: unknown): 'pause' | undefined {
  if (value === null || value === undefined) { clearMiniPlayer(pluginId); return undefined; }
  const v = value as Record<string, unknown>;
  if (typeof v !== 'object' || typeof v.page !== 'string' || typeof v.path !== 'string' || typeof v.title !== 'string') {
    throw new Error('setPlayer: expected { page, path, title, playing, wave? } or null');
  }
  const wave = Array.isArray(v.wave) ? v.wave.slice(0, 64).map((n) => Math.max(-1, Math.min(1, Number(n) || 0))) : [];
  if (timer) clearTimeout(timer);
  timer = setTimeout(expire, PLAYER_TIMEOUT_MS);
  set({ pluginId, page: v.page.slice(0, 64), path: v.path.slice(0, 1024), title: v.title.slice(0, 200), playing: v.playing === true, wave });
  if (pausing !== pluginId) return undefined;
  pausing = null;
  return v.playing === true ? 'pause' : undefined;
}

export function clearMiniPlayer(pluginId?: string): void {
  if (!state || (pluginId && state.pluginId !== pluginId)) return;
  if (timer) clearTimeout(timer);
  pausing = null;
  set(null);
}
