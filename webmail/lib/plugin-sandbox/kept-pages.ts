// konbi: which plugin pages have a frame. The page on screen always has one; a page that
// asked to be kept (api.ui.setPages, keepAlive) holds on to it after the user leaves.

/** The most pages kept out of sight; the one left longest ago goes first. */
export const MAX_KEPT_PAGES = 4;

export interface PageFrame {
  /** Account, plugin and page: another account never sees this frame. */
  key: string;
  pluginId: string;
  pageId: string;
  path: string;
  fill: boolean;
  keep: boolean;
  /** Higher for the page seen more recently. */
  seen: number;
}

export type ShownPage = Omit<PageFrame, 'seen'>;

const same = (a: PageFrame, b: PageFrame) =>
  a.key === b.key && a.path === b.path && a.fill === b.fill && a.keep === b.keep && a.seen === b.seen;

/**
 * The frames after a change. `current` is the page on screen, or null; `alive` says
 * whether an earlier frame may stay (same account, its page still offered) and whether
 * it is still one to keep. Frames never change places: moving an iframe in the document
 * reloads it. Returns `frames` itself when nothing changed.
 */
export function nextFrames(
  frames: PageFrame[],
  current: ShownPage | null,
  alive: (frame: PageFrame) => { keep: boolean } | null,
  playing: string | null = null,                        // the plugin whose page is playing
): PageFrame[] {
  const latest = frames.reduce((n, f) => Math.max(n, f.seen), 0);
  const next: PageFrame[] = [];
  let found = false;
  for (const frame of frames) {
    if (current && frame.key === current.key) {
      found = true;
      next.push({ ...current, seen: frame.seen === latest ? latest : latest + 1 });
      continue;
    }
    const state = alive(frame);
    if (state?.keep) next.push(frame.keep ? frame : { ...frame, keep: true });
  }
  if (current && !found) next.push({ ...current, seen: latest + 1 });
  const away = next.filter((f) => f.key !== current?.key).sort((a, b) => Number(b.pluginId === playing) - Number(a.pluginId === playing) || b.seen - a.seen);
  const dropped = new Set(away.slice(MAX_KEPT_PAGES).map((f) => f.key));
  const result = dropped.size ? next.filter((f) => !dropped.has(f.key)) : next;
  return result.length === frames.length && result.every((f, i) => same(f, frames[i])) ? frames : result;
}

// Where each page kept out of sight was left, for the app's own links to it: choosing
// another app and coming back returns there. The link of the app on screen goes to its
// start, as before.
let resume: ReadonlyMap<string, string> = new Map();
const listeners = new Set<() => void>();

export function setResumePaths(away: Pick<PageFrame, 'pluginId' | 'pageId' | 'path'>[]): void {
  const next = new Map(away.filter((f) => f.path).map((f) => [`${f.pluginId}/${f.pageId}`, f.path]));
  if (next.size === resume.size && [...next].every(([page, path]) => resume.get(page) === path)) return;
  resume = next;
  for (const l of listeners) l();
}

export function subscribeResumePaths(listener: () => void): () => void {
  listeners.add(listener);
  return () => { listeners.delete(listener); };
}

export function resumePaths(): ReadonlyMap<string, string> {
  return resume;
}
