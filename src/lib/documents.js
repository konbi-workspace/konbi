// Word documents (.docx, .odt) edited with EdenText, a browser word processor the
// stack serves at docs.<domain>. The plugin embeds it (?embed=1) and is the host of
// the file: it loads the bytes from SFTPGo and writes them back on Save. See
// EdenText's docs/architecture/embed.md (protocol 1).

import { baseName } from './paths.js';

export const EDITOR_EXT = ['docx', 'odt', 'dotx', 'ott'];
export const DEFAULT_EDITOR_URL = 'https://docs.dev.konbi.cc';

export const extOf = (name) => (/\.([^.\/]+)$/.exec(String(name ?? '')) || [])[1]?.toLowerCase() || '';

/** A file EdenText can open. */
export function isDocument(entry) {
  return !!entry && !entry.isDir && EDITOR_EXT.includes(extOf(entry.name ?? baseName(entry.path ?? '')));
}

/** The format Save writes back: the file's own (templates are saved as documents). */
export function saveFormat(name) {
  return ['odt', 'ott'].includes(extOf(name)) ? 'odt' : 'docx';
}

/** A new document's file name from what the user typed: .docx unless they chose .odt. */
export function documentName(raw, fallback = 'Document') {
  const name = String(raw ?? '').trim().replace(/[\/\\:\u0000-\u001f]/g, '-') || fallback;
  return ['docx', 'odt'].includes(extOf(name)) ? name : `${name}.docx`;
}

/** The editor's origin from the admin setting (https only), for postMessage and frameOrigins. */
export function editorOrigin(url) {
  try {
    const u = new URL(url || DEFAULT_EDITOR_URL);
    return u.protocol === 'https:' ? u.origin : new URL(DEFAULT_EDITOR_URL).origin;
  } catch { return new URL(DEFAULT_EDITOR_URL).origin; }
}

/**
 * Talks to one EdenText frame: requests with ids and their replies, events
 * (ready, dirty, saveRequest, warning). `post` sends to the frame.
 */
export function createEditorChannel(post, onEvent) {
  let next = 1;
  const pending = new Map();
  return {
    request(msg, transfer) {
      const id = `r${next++}`;
      return new Promise((resolve, reject) => {
        pending.set(id, { resolve, reject });
        post({ edentext: 1, id, ...msg }, transfer);
      });
    },
    /** Feed every message from the frame here. */
    receive(data) {
      if (!data || data.edentext !== 1) return;
      const wait = data.id && pending.get(data.id);
      if (wait && !['ready', 'dirty', 'saveRequest', 'warning', 'refused'].includes(data.type)) {
        pending.delete(data.id);
        if (data.error || data.ok === false) wait.reject(Object.assign(new Error(data.error || 'cancelled'), { cancelled: data.ok === false && !data.error }));
        else wait.resolve(data);
        return;
      }
      onEvent?.(data);
    },
    close() {
      for (const w of pending.values()) w.reject(new Error('closed'));
      pending.clear();
    },
  };
}
