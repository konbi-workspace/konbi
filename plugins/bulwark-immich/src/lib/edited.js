// Keeping an edited picture (SPEC F17): uploaded as a new photo, beside the original in the
// timeline (the same date), with its description; into the album being looked at too.

import { editedName } from '../../shared/photo-editor/src/photo.js';
import { uploadFiles } from './upload.js';

/** `details`: the original's AssetResponseDto; `out`: {bytes, type}. Returns {id, name,
 * inAlbum}: inAlbum false when the album refused it (the copy is saved all the same). */
export async function saveEdited(immich, details, out, { albumId } = {}) {
  const name = editedName(details.originalFileName, out.type);
  const taken = Date.parse(details.fileCreatedAt || details.localDateTime || '') || Date.now();
  const res = await uploadFiles(immich, [{ name, type: out.type, size: out.bytes.byteLength, lastModified: taken, arrayBuffer: async () => out.bytes }]);
  const [failed] = res.skipped;
  if (failed) throw new Error(failed.message || failed.reason);
  const id = res.ids[0];
  const description = details.exifInfo?.description;
  if (description) await immich.updateOne(id, { description }).catch(() => {});
  let inAlbum = true;
  if (albumId) await immich.addToAlbum(albumId, [id]).catch(() => { inAlbum = false; });
  return { id, name, inAlbum };
}
