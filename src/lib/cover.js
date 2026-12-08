// A song's cover (SPEC F35): the picture inside the file, read from its first bytes. MP3
// (ID3v2.2, 2.3, 2.4) and FLAC; any other file just has none. No library, nothing leaves the page.

const MOST = 8 * 1024 * 1024;                                   // a tag bigger than this is not read
const IMAGES = [[[0xff, 0xd8, 0xff], 'image/jpeg'], [[0x89, 0x50, 0x4e, 0x47], 'image/png'], [[0x47, 0x49, 0x46, 0x38], 'image/gif'], [[0x52, 0x49, 0x46, 0x46], 'image/webp']];

const synchsafe = (b, i) => ((b[i] & 0x7f) << 21) | ((b[i + 1] & 0x7f) << 14) | ((b[i + 2] & 0x7f) << 7) | (b[i + 3] & 0x7f);
const u32 = (b, i) => ((b[i] << 24) | (b[i + 1] << 16) | (b[i + 2] << 8) | b[i + 3]) >>> 0;
const ascii = (b, i, n) => String.fromCharCode(...b.subarray(i, i + n));

/** The image that starts in `bytes` within its first 600 bytes (after a frame's text fields), as {start, type}. */
function imageIn(bytes) {
  const end = Math.min(bytes.length - 4, 600);
  for (let i = 0; i < end; i += 1) {
    for (const [magic, type] of IMAGES) if (magic.every((m, k) => bytes[i + k] === m)) return { start: i, type };
  }
  return null;
}

function fromId3(b) {
  const version = b[3];
  if (![2, 3, 4].includes(version)) return null;
  const total = Math.min(10 + synchsafe(b, 6), b.length);
  let at = 10;
  if (b[5] & 0x40 && version >= 3) at += version === 4 ? synchsafe(b, 10) : 4 + u32(b, 10);         // extended header
  const id = version === 2 ? 3 : 4;
  while (at + id + (version === 2 ? 3 : 6) <= total) {
    const name = ascii(b, at, id);
    if (!/^[A-Z0-9]+$/.test(name)) break;                                                           // padding
    const size = version === 2 ? (b[at + 3] << 16) | (b[at + 4] << 8) | b[at + 5] : version === 4 ? synchsafe(b, at + 4) : u32(b, at + 4);
    const body = at + id + (version === 2 ? 3 : 6);
    if (size <= 0 || body + size > total) break;
    if (name === 'APIC' || name === 'PIC') {
      const data = b.subarray(body, body + size);
      const found = imageIn(data);
      if (found) return { bytes: data.slice(found.start), type: found.type };
    }
    at = body + size;
  }
  return null;
}

function fromFlac(b) {
  let at = 4;
  while (at + 4 <= b.length) {
    const last = b[at] & 0x80, type = b[at] & 0x7f, size = (b[at + 1] << 16) | (b[at + 2] << 8) | b[at + 3];
    const body = at + 4;
    if (body + size > b.length) break;
    if (type === 6) {
      let i = body + 4;                                                                            // picture type
      i += 4 + u32(b, i);                                                                          // mime
      i += 4 + u32(b, i);                                                                          // description
      i += 16;                                                                                     // width, height, depth, colours
      const length = u32(b, i);
      const data = b.slice(i + 4, i + 4 + length);
      const found = imageIn(data.subarray(0, 8));
      if (found && data.length === length) return { bytes: data, type: found.type };
    }
    if (last) break;
    at = body + size;
  }
  return null;
}

/** {bytes, type} of the cover in these first bytes of a file, or null. */
export function coverOf(bytes) {
  try {
    if (ascii(bytes, 0, 3) === 'ID3') return fromId3(bytes);
    if (ascii(bytes, 0, 4) === 'fLaC') return fromFlac(bytes);
  } catch { /* a broken tag has no cover */ }
  return null;
}

/** How much of the file to read to hold its cover: the ID3 tag (its size is in the first ten bytes), or the start of a FLAC. */
export function headLength(first) {
  if (ascii(first, 0, 3) === 'ID3') return Math.min(10 + synchsafe(first, 6), MOST);
  if (ascii(first, 0, 4) === 'fLaC') return MOST;
  return 0;
}

/** The cover of the song at this blob address, as a Blob, or null (no cover, not readable). */
export async function coverBlob(url, signal) {
  try {
    const blob = await (await fetch(url, { signal })).blob();
    const first = new Uint8Array(await blob.slice(0, 10).arrayBuffer());
    const n = headLength(first);
    if (!n) return null;
    const cover = coverOf(new Uint8Array(await blob.slice(0, n).arrayBuffer()));
    return cover ? new Blob([cover.bytes], { type: cover.type }) : null;
  } catch { return null; }
}
