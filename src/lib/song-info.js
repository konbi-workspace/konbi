// What a song's tags say, for the player: shown instead of the file's name (the name when
// the file says nothing).

import { frameAfter, peekTags, readTags, tagFrom } from './id3.js';

export const bareName = (name) => name.replace(/\.[^.]+$/, '');

/** {title, artist, album, year} of a song held whole. */
export function songInfo(name, bytes) {
  let tags = null;
  try { tags = bytes && /\.mp3$/i.test(name) ? readTags(bytes) : null; } catch { /* the name does */ }
  return { title: tags?.title || bareName(name), artist: tags?.artist || '', album: tags?.album || '', year: tags?.year || '' };
}

const WINDOW = 64 * 1024;

/** The tags of a song not held: its first bytes, and what follows a cover written before them. */
export async function headTags(client, song) {
  const first = await client.head(song, WINDOW);
  const tags = peekTags(first);
  const next = tags.title ? 0 : frameAfter(first);
  return next ? { ...tags, ...peekTags(tagFrom(first, await client.head(song, WINDOW, { from: next }))) } : tags;
}
