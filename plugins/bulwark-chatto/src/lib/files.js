// Files in messages (SPEC 6.2): what each one is, those waiting to be sent, links to
// preview, and reading Chat's files through the plugin proxy. No React.
import { MAX_MESSAGE_ATTACHMENTS, attachmentUploadRejection } from '@chatto/client/util/attachmentUpload';
import { tr } from './i18n.js';

export const MAX_FILES = MAX_MESSAGE_ATTACHMENTS;
const PICTURES = /^image\/(png|jpe?g|gif|webp|avif|bmp)$/i;

/** 'image' | 'video' | 'audio' | 'pdf' | 'file'. Anything that can run (svg, html) is a file. */
export function kindOf(file) {
  const type = String(file.contentType ?? file.type ?? '').toLowerCase().split(';')[0];
  if (PICTURES.test(type)) return 'image';
  if (type.startsWith('video/')) return 'video';
  if (type.startsWith('audio/')) return 'audio';
  return type === 'application/pdf' ? 'pdf' : 'file';
}

export function sizeLabel(bytes) {
  const n = Number(bytes);
  if (!Number.isFinite(n) || n < 0) return '';
  if (n < 1024) return `${n} B`;
  if (n < 1024 * 1024) return tr('{0} KB', Math.round(n / 1024));
  return tr('{0} MB', (n / 1024 / 1024).toFixed(n < 10 * 1024 * 1024 ? 1 : 0));
}

/** The place a picture takes, known before it arrives, so that nothing jumps. */
export function fitBox(width, height, maxWidth = 360, maxHeight = 280) {
  if (!(width > 0) || !(height > 0)) return { width: 240, height: 180 };
  const scale = Math.min(1, maxWidth / width, maxHeight / height);
  return { width: Math.max(48, Math.round(width * scale)), height: Math.max(48, Math.round(height * scale)) };
}

const REFUSALS = {
  too_large: (name, limits) => tr('{0} is bigger than {1}.', name, sizeLabel(limits.maxUploadSize)),
  video_disabled: (name) => tr('{0}: videos can’t be sent here.', name),
};

/**
 * The files waiting to be sent, per conversation: they stay while the frame lives.
 * `limits()` gives { maxUploadSize, videoProcessingEnabled }; `url` makes and frees the
 * address of a local picture.
 */
export function createFileDrafts({ limits, url = globalThis.URL }) {
  const lists = new Map();
  const listeners = new Set();
  const none = [];
  let count = 0;
  const set = (key, list) => { if (list.length) lists.set(key, list); else lists.delete(key); listeners.forEach((l) => l()); };
  const free = (item) => { if (item.preview) url.revokeObjectURL(item.preview); };
  return {
    subscribe(listener) { listeners.add(listener); return () => listeners.delete(listener); },
    /** The same array until something changes. */
    get: (key) => lists.get(key) ?? none,
    /** Takes the files it can; returns what is wrong with the others, as sentences. */
    add(key, incoming) {
      const problems = new Set();
      const list = [...(lists.get(key) ?? [])];
      for (const file of incoming) {
        if (list.length >= MAX_FILES) { problems.add(tr('A message holds at most {0} files.', MAX_FILES)); break; }
        const rules = limits();
        const refusal = attachmentUploadRejection(file, rules);
        if (refusal) { problems.add(REFUSALS[refusal](file.name, rules)); continue; }
        if (!file.size) { problems.add(tr('{0} is empty.', file.name)); continue; }
        count += 1;
        list.push({ key: `file-${count}`, file, description: '', preview: kindOf(file) === 'image' ? url.createObjectURL(file) : null });
      }
      set(key, list);
      return [...problems];
    },
    describe(key, item, description) { set(key, (lists.get(key) ?? []).map((i) => (i.key === item ? { ...i, description } : i))); },
    remove(key, item) {
      const list = lists.get(key) ?? [];
      list.filter((i) => i.key === item).forEach(free);
      set(key, list.filter((i) => i.key !== item));
    },
    /** Hands the files over to be sent. */
    take(key) {
      const list = lists.get(key) ?? [];
      list.forEach(free);
      set(key, []);
      return list.map(({ file, description }) => ({ file, description: description.trim() }));
    },
  };
}

/** The first web address written in a text, outside code: what a preview is made of. */
export function firstLink(text) {
  const plain = String(text ?? '').replace(/```[\s\S]*?(```|$)/g, ' ').replace(/`[^`\n]*`/g, ' ');
  const found = plain.match(/\bhttps?:\/\/[^\s<>"'`]+/i)?.[0];
  // Punctuation after an address, and a bracket that closes what stood before it.
  let link = found?.replace(/[.,;:!?*_~]+$/, '');
  while (link?.endsWith(')') && link.split('(').length < link.split(')').length) link = link.slice(0, -1);
  return link && link.length > 'https://'.length ? link : null;
}

/**
 * Chat's files as the frame can show them. Addresses are signed and expire, so what is
 * kept goes by a key of the file's, not by its address.
 *   origin            Chat's as the proxy knows it: nothing else is read
 *   read(url)         resolves to { status, body: ArrayBuffer } through the proxy
 *   budget            bytes kept for files nobody shows any more
 */
export function createAssets({ origin, read, url = globalThis.URL, Blob = globalThis.Blob, parallel = 4, budget = 60 * 1024 * 1024 }) {
  const kept = new Map();                                 // key -> { promise, address, size, holders }
  const waiting = [];
  let running = 0;
  const next = () => {
    while (running < parallel && waiting.length) { running += 1; waiting.shift()(); }
  };
  const queued = (work) => new Promise((resolve, reject) => {
    waiting.push(() => work().then(resolve, reject).finally(() => { running -= 1; next(); }));
    next();
  });
  /**
   * The address to read a file at, or null if it isn't Chat's. Chat writes its files'
   * addresses with its public name; the proxy knows it by another. So a path below
   * /assets/ is always asked of Chat, wherever the address says it lives.
   */
  const here = (address) => {
    try {
      const chat = new URL(origin);
      const full = new URL(address, chat);
      if (full.origin === chat.origin) return full.href;
      return full.pathname.startsWith('/assets/') ? new URL(`${chat.origin}${full.pathname}${full.search}`).href : null;
    } catch { return null; }
  };
  const bytes = (address) => {
    const full = here(address);
    if (!full) return Promise.reject(Object.assign(new Error('not a file of Chat’s'), { status: 0 }));
    return queued(async () => {
      const res = await read(full);
      if (res.status !== 200 && res.status !== 206) throw Object.assign(new Error(`HTTP ${res.status}`), { status: res.status });
      return res.body;
    });
  };
  const trim = () => {
    let spare = [...kept.values()].reduce((sum, e) => sum + (e.holders ? 0 : e.size), 0);
    for (const [key, entry] of kept) {
      if (spare <= budget) break;
      if (entry.holders || !entry.address) continue;
      url.revokeObjectURL(entry.address);
      kept.delete(key);
      spare -= entry.size;
    }
  };
  return {
    bytes, here,
    /**
     * An address the frame can show for a file, held until `release` is called.
     * `fresh()` gives a new signed address when the old one is no longer accepted.
     */
    hold(key, address, type, fresh) {
      let entry = kept.get(key);
      if (!entry) {
        entry = { holders: 0, size: 0, address: null };
        const made = entry;
        entry.promise = bytes(address)
          .catch(async (error) => {
            const again = [401, 403, 404, 410].includes(error.status) ? await fresh?.() : null;
            if (!again) throw error;
            return bytes(again);
          })
          .then((body) => {
            made.size = body.byteLength;
            made.address = url.createObjectURL(new Blob([body], type ? { type } : undefined));
            trim();
            return made.address;
          })
          .catch((error) => { if (kept.get(key) === made) kept.delete(key); throw error; });
        kept.set(key, entry);
      }
      entry.holders += 1;
      // Used again: last in line to go.
      kept.delete(key); kept.set(key, entry);
      let held = true;
      return { promise: entry.promise, release: () => { if (held) { held = false; entry.holders -= 1; trim(); } } };
    },
  };
}
