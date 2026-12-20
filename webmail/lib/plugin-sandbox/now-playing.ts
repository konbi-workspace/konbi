// konbi: what a plugin is playing (a song in Drive), passed on to the plugins that ask for
// it with an `onNowPlaying({ title })` hook (Chat shows it as a status). The plugin that
// plays decides what is told, with `api.ui.setNowPlaying`; the webmail keeps nothing.

type Listener = (title: string | null) => Promise<unknown>;

const listeners = new Map<string, Listener>();

/** A plugin with the hook, as long as it runs. */
export function addNowPlayingListener(pluginId: string, listener: Listener): { dispose: () => void } {
  listeners.set(pluginId, listener);
  return { dispose: () => { if (listeners.get(pluginId) === listener) listeners.delete(pluginId); } };
}

/**
 * `title`: what plays now; null: nothing does; undefined: only ask. Answers whether another
 * plugin listens.
 */
export function announceNowPlaying(from: string, title: unknown): boolean {
  const others = Array.from(listeners).filter(([id]) => id !== from);
  if (title !== undefined) {
    const said = typeof title === 'string' ? title.replace(/\s+/g, ' ').trim().slice(0, 200) || null : null;
    for (const [, listener] of others) void listener(said).catch(() => {});
  }
  return others.length > 0;
}
