// F2 "Attach copies": download each picked file from SFTPGo, upload it to the
// mail server, hand it to the composer. Pattern from Bulwark's Nextcloud plugin (AGPL-3.0).

import { BUFFERED_LIMIT } from './client.js';
import { SftpgoError, mailError } from './errors.js';

/** Whether a file can be attached as a copy (the proxy's buffered limit). */
export function attachable(entry) {
  return !entry.isDir && (Number(entry.size) || 0) <= BUFFERED_LIMIT;
}

/** A MIME type from the file name, for the composer; the mail server sniffs nothing. */
export function mimeType(name) {
  const ext = String(name).toLowerCase().split('.').pop();
  return {
    pdf: 'application/pdf', txt: 'text/plain', csv: 'text/csv', md: 'text/markdown', html: 'text/html',
    png: 'image/png', jpg: 'image/jpeg', jpeg: 'image/jpeg', gif: 'image/gif', webp: 'image/webp', svg: 'image/svg+xml',
    zip: 'application/zip', json: 'application/json', xml: 'application/xml', eml: 'message/rfc822',
    doc: 'application/msword', docx: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
    xls: 'application/vnd.ms-excel', xlsx: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
    ppt: 'application/vnd.ms-powerpoint', pptx: 'application/vnd.openxmlformats-officedocument.presentationml.presentation',
    odt: 'application/vnd.oasis.opendocument.text', ods: 'application/vnd.oasis.opendocument.spreadsheet',
    mp3: 'audio/mpeg', mp4: 'video/mp4', ics: 'text/calendar', vcf: 'text/vcard',
  }[ext] ?? 'application/octet-stream';
}

/**
 * Download each file and attach it. `onAttach(blob)` is the composer's attach
 * (resolves false when the composer refuses, e.g. the message would get too
 * big). Resolves to the names attached; stops at the first problem.
 */
export async function attachEntries(api, client, entries, { onAttach, onProgress, signal } = {}) {
  const attached = [];
  for (let i = 0; i < entries.length; i++) {
    const entry = entries[i];
    if (signal?.aborted) throw new SftpgoError('cancelled');
    if (!attachable(entry)) throw new SftpgoError('too_large', { detail: entry.name });
    const report = (loaded, total) => onProgress?.({ index: i, count: entries.length, name: entry.name, loaded, total: total || entry.size || 0 });
    report(0, entry.size);
    const bytes = await client.download(entry, { signal, onProgress: report });
    if (signal?.aborted) throw new SftpgoError('cancelled');
    const type = mimeType(entry.name);
    let blob;
    try {
      blob = await api.jmap.uploadBlob(bytes, entry.name, type);
    } catch (err) {
      throw mailError(err, signal);
    }
    const ok = await onAttach({ blobId: blob.blobId, name: entry.name, type: blob.type || type, size: blob.size ?? bytes.byteLength });
    if (ok === false) throw new SftpgoError('attach_refused', { detail: entry.name });
    attached.push(entry.name);
  }
  return attached;
}
