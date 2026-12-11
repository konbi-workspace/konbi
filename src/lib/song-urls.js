// Songs fetched ahead, ready to play (SPEC F39): the file's bytes and an address for the
// player, so that going on to the next song waits for nothing. A few are kept, the oldest
// let go. The one playing is asked for at every drawing, so it stays among the newest.

import { mediaType } from './preview.js';

const MOST = 5;                                          // the one playing, two ahead, one behind, one spare
const kept = new Map();                                  // key → {path, url, bytes}; oldest first
let loaded = null;                                       // the address the player has: never let go

export const hold = (url) => { loaded = url; };

export function peekSong(key) {
  const song = kept.get(key);
  if (!song) return null;
  kept.delete(key); kept.set(key, song);
  return song;
}

/** The address of a song's bytes, made once. */
export function keepSong(key, file, bytes) {
  const had = peekSong(key);
  if (had) return had;
  const song = { path: file.path, bytes, url: URL.createObjectURL(new Blob([bytes], { type: mediaType(file.name) })) };
  kept.set(key, song);
  for (const [oldest, gone] of kept) {
    if (kept.size <= MOST) break;
    if (gone.url === loaded) continue;
    kept.delete(oldest); URL.revokeObjectURL(gone.url);
  }
  return song;
}

export function forgetSongs() { for (const song of kept.values()) URL.revokeObjectURL(song.url); kept.clear(); loaded = null; }
