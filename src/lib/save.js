// F4: save one attachment, or the whole message as .eml, to SFTPGo.
// Pattern from Bulwark's Nextcloud plugin (AGPL-3.0).

import { mailError } from './errors.js';
import { cleanName, joinPath, uniqueName } from './paths.js';

export const SAVE_FOLDER_KEY = 'saveFolder';

/**
 * Where an upload goes: a free name in `folder`. SFTPGo's upload overwrites,
 * so an existing name gets " (2)" and so on. The folder is made on upload.
 */
export async function planUpload(client, folder, name) {
  const taken = await client.names(folder);
  return joinPath(folder, uniqueName(name, taken));
}

/** A file name for a message: its subject, or "message", plus .eml. */
export function emlName(subject) {
  // Also drop what Windows can't have in a name: people sync these folders over WebDAV.
  const base = String(subject ?? '').replace(/[<>:"\\|?*]/g, '-').replace(/\s+/g, ' ').trim().slice(0, 120);
  return `${base ? cleanName(base) : 'message'}.eml`;
}

/** Save one attachment of a message. Resolves to its path in SFTPGo. */
export async function saveAttachment(api, client, { emailId, blobId, name }, folder, { onProgress, signal } = {}) {
  let data;
  try { data = await api.email.getAttachment(emailId, blobId); } catch (err) { throw mailError(err, signal); }
  const path = await planUpload(client, folder, name || data?.name || 'attachment');
  return client.upload(path, data.data, { onProgress, signal });
}

/** Save the message's source as an .eml file. Resolves to its path in SFTPGo. */
export async function saveMessage(api, client, { emailId, name }, folder, { onProgress, signal } = {}) {
  let raw;
  try { raw = await api.email.getRaw(emailId); } catch (err) { throw mailError(err, signal); }
  const path = await planUpload(client, folder, name || 'message.eml');
  return client.upload(path, raw, { onProgress, signal });
}
