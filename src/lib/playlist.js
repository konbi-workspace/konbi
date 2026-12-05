// The other songs of a folder, for the Winamp player's list (SPEC F30). Every song is fetched
// whole through the proxy, so only a few are taken: those after the one opened, then those
// before it.

import { parentPath } from './paths.js';
import { mediaType, previewKind } from './preview.js';

export const MOST_SONGS = 12;
export const SONG_LIMIT = 25 * 1024 * 1024;
export const LIST_LIMIT = 100 * 1024 * 1024;

/** The entries to add after `path`, in playing order, within the limits. */
export function following(entries, path) {
  const songs = entries.filter((e) => !e.isDir && previewKind(e.name) === 'audio');
  const at = songs.findIndex((e) => e.path === path);
  const order = at < 0 ? songs : [...songs.slice(at + 1), ...songs.slice(0, at)];
  const out = [];
  let total = 0;
  for (const e of order) {
    if (out.length >= MOST_SONGS - 1) break;
    if (e.size > SONG_LIMIT || total + e.size > LIST_LIMIT) continue;
    total += e.size;
    out.push(e);
  }
  return out;
}

/** A song for the player page. It gets its own copy of the bytes (handed over, not shared:
 * ours may stay in Drive's memory of files). */
export function songMessage(type, bytes, name) {
  return { konbiwinamp: 1, type, track: { name, mime: mediaType(name), bytes: new Uint8Array(bytes).slice().buffer } };
}

/** Fetch them one at a time (the proxy), handing each over as it arrives. One that fails is
 * left out. */
export async function loadSongs(client, path, add, { signal } = {}) {
  const entries = await client.list(parentPath(path));
  for (const e of following(entries, path)) {
    if (signal?.aborted) return;
    try {
      const bytes = await client.read(e, { signal });
      if (!signal?.aborted) add(bytes, e.name);
    } catch { /* that song only */ }
  }
}
