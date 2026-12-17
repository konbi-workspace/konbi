// "Compress" on a heavy file of a message being written (SPEC F53). A picture is redrawn
// smaller in the browser (nothing leaves it); a PDF goes to konbi's service, which has
// Ghostscript rewrite it and keeps nothing. The smaller file takes the original's place.

export const PICTURE_SIDE = 2048;       // the longest side of a compressed picture, in pixels
export const PICTURE_QUALITY = 0.8;
export const PDF_LEVEL = 'medium';
export const WORTH_IT = 0.9;            // not worth changing the file for less than 10 % off
export const MOST = 25 * 1024 * 1024;   // what a plugin may read of an attachment

const PICTURE = { 'image/jpeg': 'jpg', 'image/png': 'png' };

/** 'picture', 'pdf' or null: what this attachment is to us. */
export function kindOf({ name, type, size }) {
  if (Number(size) > MOST) return null;
  if (PICTURE[type]) return 'picture';
  if (type === 'application/pdf' || /\.pdf$/i.test(name || '')) return 'pdf';
  return null;
}

export function fit(width, height, side = PICTURE_SIDE) {
  const ratio = Math.min(1, side / Math.max(width, height));
  return { width: Math.max(1, Math.round(width * ratio)), height: Math.max(1, Math.round(height * ratio)) };
}

/** The name with the extension of what the file now is. */
export function renamed(name, type) {
  const ext = PICTURE[type];
  const ok = ext === 'jpg' ? /\.jpe?g$/i : /\.png$/i;
  return !ext || ok.test(name) ? name : `${name.replace(/\.[^.]*$/, '')}.${ext}`;
}

/** Whether a drawn picture has any see-through pixel. */
export function seeThrough(rgba) {
  for (let i = 3; i < rgba.length; i += 4) if (rgba[i] < 255) return true;
  return false;
}

/** A JPEG (a PNG when it has transparency) no larger than PICTURE_SIDE, the right way up. */
export async function shrinkPicture(data, type) {
  const source = await createImageBitmap(new Blob([data], { type }), { imageOrientation: 'from-image' });
  const { width, height } = fit(source.width, source.height);
  const canvas = new OffscreenCanvas(width, height);
  const pen = canvas.getContext('2d');
  pen.imageSmoothingQuality = 'high';
  pen.drawImage(source, 0, 0, width, height);
  source.close?.();
  const as = type === 'image/png' && seeThrough(pen.getImageData(0, 0, width, height).data) ? 'image/png' : 'image/jpeg';
  const blob = await canvas.convertToBlob({ type: as, quality: PICTURE_QUALITY });
  return { data: await blob.arrayBuffer(), type: blob.type || as };
}

// Typing while the file is read makes the composer answer "composer_changed": ask again.
async function read(api, composerId, id) {
  for (let tries = 1; ; tries++) {
    try { return await api.composer.readAttachment(composerId, id); } catch (err) {
      if (tries >= 3 || !/composer_changed/.test(err?.message)) throw err;
    }
  }
}

/**
 * Compress one attachment in place. Resolves to {before, after}, or {before} when it
 * wouldn't get meaningfully smaller (nothing changed then). Rejects with an Error whose
 * `reason` is the service's, or 'failed'.
 */
export async function compressAttachment(api, service, composerId, attachment, { picture = shrinkPicture } = {}) {
  const fail = (reason) => Object.assign(new Error(reason), { reason });
  const kind = kindOf(attachment);
  const file = await read(api, composerId, attachment.id);
  let smaller;
  if (kind === 'picture') smaller = await picture(file.data, attachment.type);
  else {
    if (!service) throw fail('unavailable');
    const answer = await service.shrinkFile(file.data, PDF_LEVEL);
    if (answer.error) throw fail(answer.error);
    smaller = { data: answer.data, type: 'application/pdf' };
  }
  const before = file.data.byteLength;
  const after = smaller.data.byteLength;
  if (!after || after > before * WORTH_IT) return { before };
  const name = renamed(attachment.name, smaller.type);
  const blob = await api.jmap.uploadBlob(smaller.data, name, smaller.type);
  const done = await api.composer.replaceAttachment(composerId, attachment.id, { blobId: blob.blobId, name, type: smaller.type, size: blob.size ?? after });
  if (!done) throw fail('failed');
  return { before, after };
}
