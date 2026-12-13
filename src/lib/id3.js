// A song's tags (SPEC F38): read and rewrite the ID3 tag of an MP3 (v2.2, 2.3, 2.4, and the
// old v1 at the end). Only what the person changed is rewritten: every other frame is copied
// byte for byte, and the sound is not touched. A tag that can't be read whole is refused
// rather than written back with something missing.

export const FIELDS = ['title', 'artist', 'album', 'albumArtist', 'year', 'track', 'genre'];

const IDS = {
  2: { title: 'TT2', artist: 'TP1', album: 'TAL', albumArtist: 'TP2', year: 'TYE', track: 'TRK', genre: 'TCO', picture: 'PIC' },
  3: { title: 'TIT2', artist: 'TPE1', album: 'TALB', albumArtist: 'TPE2', year: 'TYER', track: 'TRCK', genre: 'TCON', picture: 'APIC' },
  4: { title: 'TIT2', artist: 'TPE1', album: 'TALB', albumArtist: 'TPE2', year: 'TDRC', track: 'TRCK', genre: 'TCON', picture: 'APIC' },
};

const synchsafe = (b, i) => ((b[i] & 0x7f) << 21) | ((b[i + 1] & 0x7f) << 14) | ((b[i + 2] & 0x7f) << 7) | (b[i + 3] & 0x7f);
const u32 = (b, i) => ((b[i] << 24) | (b[i + 1] << 16) | (b[i + 2] << 8) | b[i + 3]) >>> 0;
const toSynchsafe = (n) => [(n >> 21) & 127, (n >> 14) & 127, (n >> 7) & 127, n & 127];
const to32 = (n) => [(n >>> 24) & 255, (n >>> 16) & 255, (n >>> 8) & 255, n & 255];
const ascii = (b, i, n) => String.fromCharCode(...b.subarray(i, i + n));
const chars = (s) => Array.from(s, (c) => c.charCodeAt(0));

function concat(parts) {
  const out = new Uint8Array(parts.reduce((n, p) => n + p.length, 0));
  let at = 0;
  for (const p of parts) { out.set(p, at); at += p.length; }
  return out;
}

/** Undoes "unsynchronisation": a 00 put after every FF. */
function resync(b) {
  const out = new Uint8Array(b.length);
  let n = 0;
  for (let i = 0; i < b.length; i += 1) {
    out[n++] = b[i];
    if (b[i] === 0xff && b[i + 1] === 0) i += 1;
  }
  return out.subarray(0, n);
}

const unreadable = () => new Error('unreadable tag');

/** The tag at the start of the file: {version, frames, length}; length 0 when there is none.
 *  `partial`: these are only the file's first bytes, so the frames held whole are given. */
function parse(bytes, partial = false) {
  if (bytes.length < 10 || ascii(bytes, 0, 3) !== 'ID3') return { version: 3, frames: [], length: 0 };
  const version = bytes[3], flags = bytes[5];
  if (![2, 3, 4].includes(version) || (version === 2 && flags & 0x40)) throw unreadable();
  const size = synchsafe(bytes, 6);
  const length = 10 + size + (version === 4 && flags & 0x10 ? 10 : 0);       // and its footer
  if (length > bytes.length && !partial) throw unreadable();
  let b = bytes.subarray(10, 10 + size);
  if (version < 4 && flags & 0x80) b = resync(b);                           // 2.4 does it frame by frame
  let at = 0;
  if (version >= 3 && flags & 0x40) at = version === 4 ? synchsafe(b, 0) : 4 + u32(b, 0);   // extended header: not kept
  const idLength = version === 2 ? 3 : 4, head = version === 2 ? 6 : 10;
  const frames = [];
  while (at + head <= b.length && b[at] !== 0) {
    const id = ascii(b, at, idLength);
    const n = version === 2 ? (b[at + 3] << 16) | (b[at + 4] << 8) | b[at + 5] : version === 4 ? synchsafe(b, at + 4) : u32(b, at + 4);
    if (partial && at + head + n > b.length) return { version, frames, length };
    if (!/^[A-Z0-9]+$/.test(id) || at + head + n > b.length) throw unreadable();
    const frameFlags = version === 2 ? [] : [b[at + 8], b[at + 9] | (version === 4 && flags & 0x80 ? 0x02 : 0)];
    frames.push({ id, flags: frameFlags, data: b.subarray(at + head, at + head + n) });
    at += head + n;
  }
  if (!partial && b.subarray(at).some((x) => x !== 0)) throw unreadable();              // only padding may follow
  return { version, frames, length };
}

/** For a file's first bytes that stop inside a frame (a cover written first): where the next
 *  frame starts in the file, else 0. Not for an unsynchronised tag, whose offsets differ. */
export function frameAfter(bytes) {
  if (bytes.length < 20 || ascii(bytes, 0, 3) !== 'ID3' || ![3, 4].includes(bytes[3]) || bytes[5] & 0xc0) return 0;
  const end = 10 + synchsafe(bytes, 6);
  for (let at = 10; at + 10 <= bytes.length && bytes[at] !== 0;) {
    const next = at + 10 + (bytes[3] === 4 ? synchsafe(bytes, at + 4) : u32(bytes, at + 4));
    if (next > bytes.length) return next < end ? next : 0;
    at = next;
  }
  return 0;
}

/** Those later bytes as the start of a file, for peekTags. */
export const tagFrom = (first, later) => concat([first.subarray(0, 5), [0], toSynchsafe(later.length), later]);

/** A frame's content as text can be read: not compressed or encrypted, unsynchronisation undone. */
function content(version, frame) {
  const [, f = 0] = frame.flags;
  if (version === 3) return f & 0xc0 ? null : frame.data.subarray(f & 0x20 ? 1 : 0);
  if (version === 4) {
    if (f & 0x0c) return null;
    const data = frame.data.subarray((f & 0x40 ? 1 : 0) + (f & 0x01 ? 4 : 0));
    return f & 0x02 ? resync(data) : data;
  }
  return frame.data;
}

function decode(data) {
  if (!data?.length) return '';
  const code = data[0];
  let body = data.subarray(1);
  let label = ['windows-1252', 'utf-16le', 'utf-16be', 'utf-8'][code] ?? 'windows-1252';
  if (code === 1 && body[0] === 0xfe && body[1] === 0xff) label = 'utf-16be';
  const text = new TextDecoder(label).decode(body);
  return text.split('\0').map((s) => s.replace(/^﻿/, '')).filter(Boolean).join(' / ');
}

function textFrame(version, text) {
  if (version === 4) return concat([[3], new TextEncoder().encode(text)]);
  if (chars(text).every((c) => c <= 0xff)) return Uint8Array.from([0, ...chars(text)]);
  const out = [1, 0xff, 0xfe];
  for (const c of chars(text)) out.push(c & 255, c >> 8);
  return Uint8Array.from(out);
}

/** An APIC (or PIC) frame's picture: {type, kind, bytes}, kind 3 being the front cover. */
function picture(version, data) {
  if (!data || data.length < 8) return null;
  let at = 1;
  let type;
  if (version === 2) {
    type = ascii(data, 1, 3) === 'PNG' ? 'image/png' : 'image/jpeg';
    at = 4;
  } else {
    const end = data.indexOf(0, at);
    if (end < 0) return null;
    type = ascii(data, at, end - at);
    at = end + 1;
  }
  const kind = data[at++];
  // The description ends with one zero, two in UTF-16.
  if (data[0] === 1 || data[0] === 2) { while (at + 1 < data.length && (data[at] || data[at + 1])) at += 2; at += 2; }
  else { while (at < data.length && data[at]) at += 1; at += 1; }
  if (at >= data.length) return null;
  return { type: type.includes('/') ? type : `image/${type.toLowerCase()}`, kind, bytes: data.slice(at) };
}

const pictureFrame = (version, { bytes, type }) => concat([
  version === 2 ? [0, ...chars(type === 'image/png' ? 'PNG' : 'JPG'), 3, 0] : [0, ...chars(type), 0, 3, 0],
  bytes,
]);

const hasV1 = (b) => b.length >= 128 && ascii(b, b.length - 128, 3) === 'TAG';

const V1 = { title: [3, 30], artist: [33, 30], album: [63, 30], year: [93, 4] };

function readV1(bytes) {
  const b = bytes.subarray(bytes.length - 128);
  const field = ([at, n]) => new TextDecoder('windows-1252').decode(b.subarray(at, at + n)).split('\0')[0].trim();
  const out = Object.fromEntries(Object.entries(V1).map(([k, where]) => [k, field(where)]));
  if (b[125] === 0 && b[126]) out.track = String(b[126]);
  return out;
}

/** The old tag follows the new values, so that no player shows what was there before. */
function writeV1(tag, changes) {
  const b = tag.slice();
  for (const [key, [at, n]] of Object.entries(V1)) {
    if (!(key in changes)) continue;
    b.fill(0, at, at + n);
    b.set(chars(changes[key]).slice(0, n).map((c) => (c <= 0xff ? c : 63)), at);
  }
  if ('track' in changes) { b[125] = 0; b[126] = Math.min(255, parseInt(changes.track, 10) || 0); }
  if ('genre' in changes) b[127] = 255;                                     // v1 has numbers only
  return b;
}

/** The text fields held by a file's first bytes, for a list; {} when there are none. */
export function peekTags(bytes) {
  try {
    const { version, frames } = parse(bytes, true);
    const out = {};
    for (const key of FIELDS) {
      const frame = frames.find((f) => f.id === IDS[version][key]);
      if (frame) out[key] = decode(content(version, frame));
    }
    return out;
  } catch { return {}; }
}

/** What the file says about the song: every field of FIELDS as text, and the cover or null.
 *  Throws when the tag can't be read whole. */
export function readTags(bytes) {
  const { version, frames } = parse(bytes);
  const ids = IDS[version];
  const old = hasV1(bytes) ? readV1(bytes) : {};
  const out = {};
  for (const key of FIELDS) {
    const frame = frames.find((f) => f.id === ids[key]);
    out[key] = frame ? decode(content(version, frame)) : old[key] ?? '';
  }
  const pictures = frames.filter((f) => f.id === ids.picture).map((f) => picture(version, content(version, f))).filter(Boolean);
  out.cover = pictures.find((p) => p.kind === 3) ?? pictures[0] ?? null;
  return out;
}

/**
 * The file with `changes` made: any of FIELDS as text ('' removes it), and `cover` as
 * {bytes, type} (the new front cover) or null (no picture at all).
 */
export function writeTags(bytes, changes) {
  const { version, frames, length } = parse(bytes);
  const ids = IDS[version];
  let kept = frames;
  const added = [];
  const make = (id, data) => ({ id, flags: version === 2 ? [] : [0, 0], data });
  for (const key of FIELDS) {
    if (!(key in changes)) continue;
    // 2.3 files sometimes carry 2.4's year frame, and the other way round: one year only.
    const gone = key === 'year' && version > 2 ? ['TYER', 'TDRC'] : [ids[key]];
    kept = kept.filter((f) => !gone.includes(f.id));
    const text = String(changes[key]).replace(/\0/g, '').trim();
    if (text) added.push(make(ids[key], textFrame(version, text)));
  }
  if ('cover' in changes) {
    // A new cover takes the place of the front one (and of the one shown); a back cover stays.
    let shown = false;
    kept = kept.filter((f) => {
      if (f.id !== ids.picture) return true;
      if (!changes.cover) return false;
      const p = picture(version, content(version, f));
      const front = !p || p.kind === 3 || p.kind === 0 || !shown;
      shown = true;
      return !front;
    });
    if (changes.cover) added.unshift(make(ids.picture, pictureFrame(version, changes.cover)));
  }
  const parts = [];
  for (const f of [...added, ...kept]) {
    const n = f.data.length;
    const size = version === 2 ? to32(n).slice(1) : version === 4 ? toSynchsafe(n) : to32(n);
    parts.push(Uint8Array.from([...chars(f.id), ...size, ...f.flags]), f.data);
  }
  const body = parts.length ? concat([...parts, new Uint8Array(1024)]) : new Uint8Array(0);   // room for a later change
  const header = body.length ? Uint8Array.from([...chars('ID3'), version, 0, 0, ...toSynchsafe(body.length)]) : new Uint8Array(0);
  let sound = bytes.subarray(length);
  if (hasV1(sound)) sound = concat([sound.subarray(0, sound.length - 128), writeV1(sound.subarray(sound.length - 128), changes)]);
  return concat([header, body, sound]);
}
