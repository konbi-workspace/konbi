// A zip of files kept as they are (pictures don't compress further): all that lighter copies
// need (SPEC F20). Written here because the webmail refuses a plugin whose bundle builds code
// from text, as the zip libraries' polyfills do. No ZIP64: far under its limits.

const CRC = Array.from({ length: 256 }, (_, n) => {
  let c = n;
  for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
  return c >>> 0;
});

export function crc32(bytes) {
  let c = 0xffffffff;
  for (let i = 0; i < bytes.length; i++) c = CRC[(c ^ bytes[i]) & 0xff] ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
}

const UTF8 = 0x0800;                                    // the names are UTF-8

/** `files`: [{ name, bytes }] -> the archive, as a Uint8Array. */
export function storedZip(files, now = new Date()) {
  const time = (now.getHours() << 11) | (now.getMinutes() << 5) | (now.getSeconds() >> 1);
  const date = ((now.getFullYear() - 1980) << 9) | ((now.getMonth() + 1) << 5) | now.getDate();
  const enc = new TextEncoder();
  const entries = files.map((f) => ({ name: enc.encode(f.name), bytes: new Uint8Array(f.bytes), crc: 0, at: 0 }));
  const size = entries.reduce((n, e) => n + 30 + 46 + 2 * e.name.length + e.bytes.length, 22);
  const out = new Uint8Array(size);
  const view = new DataView(out.buffer);
  let at = 0;
  const u16 = (v) => { view.setUint16(at, v, true); at += 2; };
  const u32 = (v) => { view.setUint32(at, v, true); at += 4; };
  const raw = (b) => { out.set(b, at); at += b.length; };
  // What both headers of a file say.
  const common = (e) => { u16(20); u16(UTF8); u16(0); u16(time); u16(date); u32(e.crc); u32(e.bytes.length); u32(e.bytes.length); u16(e.name.length); u16(0); };
  for (const e of entries) {
    e.crc = crc32(e.bytes); e.at = at;
    u32(0x04034b50); common(e); raw(e.name); raw(e.bytes);
  }
  const directory = at;
  for (const e of entries) {
    u32(0x02014b50); u16(20); common(e); u16(0); u16(0); u16(0); u32(0); u32(e.at); raw(e.name);
  }
  const length = at - directory;
  u32(0x06054b50); u16(0); u16(0); u16(entries.length); u16(entries.length); u32(length); u32(directory); u16(0);
  return out;
}
