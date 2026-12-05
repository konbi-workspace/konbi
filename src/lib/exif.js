// A JPEG's camera data (EXIF: date taken, camera, place), carried over to an edited copy,
// which the canvas writes without any. Pure.

/** The original's EXIF segment (marker and length included), or null. */
export function exifSegment(bytes) {
  const u8 = bytes instanceof Uint8Array ? bytes : new Uint8Array(bytes);
  if (u8[0] !== 0xff || u8[1] !== 0xd8) return null;
  for (let at = 2; at + 4 <= u8.length && u8[at] === 0xff;) {
    const marker = u8[at + 1];
    if (marker === 0xda) return null;                   // the picture starts
    const length = (u8[at + 2] << 8) | u8[at + 3];
    if (length < 2 || at + 2 + length > u8.length) return null;
    if (marker === 0xe1 && String.fromCharCode(...u8.subarray(at + 4, at + 10)) === 'Exif\0\0') return u8.slice(at, at + 2 + length);
    at += 2 + length;
  }
  return null;
}

/** Makes a copy of the segment true of the edited picture: upright (the turn is in the
 * pixels now), its new size, and no thumbnail (it showed the old picture). Null when the
 * data can't be followed: better none than wrong. */
export function fixExif(segment, { width, height }) {
  const s = segment.slice();
  const tiff = 10;
  const view = new DataView(s.buffer, s.byteOffset, s.byteLength);
  const little = s[tiff] === 0x49;
  const u16 = (at) => view.getUint16(at, little), u32 = (at) => view.getUint32(at, little);
  const write = (entry, value) => {
    if (u16(entry + 2) === 3) view.setUint16(entry + 8, Math.min(value, 0xffff), little);
    else view.setUint32(entry + 8, value, little);
  };
  const entries = (ifd, each) => {
    const count = u16(ifd);
    for (let i = 0; i < count; i++) each(ifd + 2 + i * 12);
    return ifd + 2 + count * 12;
  };
  try {
    if (u16(tiff + 2) !== 42) return null;
    let sub = 0;
    const next = entries(tiff + u32(tiff + 4), (e) => {
      if (u16(e) === 0x0112) write(e, 1);                // orientation
      if (u16(e) === 0x8769) sub = tiff + u32(e + 8);    // the camera's own directory
    });
    view.setUint32(next, 0, little);                     // the thumbnail's directory
    if (sub) entries(sub, (e) => { if (u16(e) === 0xa002) write(e, width); if (u16(e) === 0xa003) write(e, height); });
    return s;
  } catch { return null; }                               // offsets out of the segment
}

/** `jpeg` (fresh from the canvas) with the original's camera data, where it has some. */
export function keepExif(original, jpeg, size) {
  const found = original && exifSegment(original);
  const segment = found && fixExif(found, size);
  if (!segment) return jpeg;
  const out = new Uint8Array(jpeg.length + segment.length);
  out.set(jpeg.subarray(0, 2)); out.set(segment, 2); out.set(jpeg.subarray(2), 2 + segment.length);
  return out;
}
