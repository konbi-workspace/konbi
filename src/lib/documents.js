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
export function editorOrigin(url, fallback = DEFAULT_EDITOR_URL) {
  try {
    const u = new URL(url || fallback);
    return u.protocol === 'https:' ? u.origin : new URL(fallback).origin;
  } catch { return new URL(fallback).origin; }
}

// Whiteboards (.excalidraw) with konbi draw, an Excalidraw page the stack serves
// at draw.<domain> (infra/stack/draw), same request/event shape under `konbidraw`.
export const DRAW_EXT = ['excalidraw'];
export const MARKDOWN_EXT = ['md', 'markdown', 'mdown', 'mkd'];
export const DEFAULT_DRAW_URL = 'https://draw.dev.konbi.cc';

/** A whiteboard the drawing editor opens. */
export function isDrawing(entry) {
  return !!entry && !entry.isDir && DRAW_EXT.includes(extOf(entry.name ?? baseName(entry.path ?? '')));
}

/** A Markdown file, opened in the konbi Markdown editor (Toast UI, on the draw host). */
export function isMarkdown(entry) {
  return !!entry && !entry.isDir && MARKDOWN_EXT.includes(extOf(entry.name ?? baseName(entry.path ?? '')));
}

// Spreadsheets with konbi sheet (open-xlsx-editor), a page served beside konbi draw
// (infra/stack/draw/sheet.html), same request/event shape under `konbisheet`.
export const SHEET_EXT = ['xlsx', 'xlsm'];

/** A workbook the spreadsheet editor opens. */
export function isSheet(entry) {
  return !!entry && !entry.isDir && SHEET_EXT.includes(extOf(entry.name ?? baseName(entry.path ?? '')));
}

/** Anything Drive opens in an editor. */
export const isEditable = (entry) => isDocument(entry) || isDrawing(entry) || isMarkdown(entry) || isSheet(entry);

/** A new spreadsheet's file name from what the user typed. */
export function sheetName(raw, fallback = 'Spreadsheet') {
  const name = String(raw ?? '').trim().replace(/[\/\\:\u0000-\u001f]/g, '-') || fallback;
  return extOf(name) === 'xlsx' ? name : `${name}.xlsx`;
}

// What the spreadsheet editor's "Save As" may hand over to be downloaded.
const DOWNLOADS = {
  xlsx: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
  xlsm: 'application/vnd.ms-excel.sheet.macroEnabled.12', csv: 'text/csv', txt: 'text/plain',
};

/** The name and type to download an editor's file as, or null: the frame doesn't choose freely. */
export function downloadAs(raw) {
  const name = String(raw ?? '').split(/[\/\\]/).pop().replace(/[:\u0000-\u001f]/g, '-');
  return DOWNLOADS[extOf(name)] ? { filename: name, contentType: DOWNLOADS[extOf(name)] } : null;
}

/** A new Markdown file's name from what the user typed. */
export function markdownName(raw, fallback = 'Notes') {
  const name = String(raw ?? '').trim().replace(/[\/\\:\u0000-\u001f]/g, '-') || fallback;
  return MARKDOWN_EXT.includes(extOf(name)) ? name : `${name}.md`;
}

/** A new text file's name from what the user typed: their extension if Drive edits it as
 * text (`known`), Markdown's own, else .txt added. */
export function textName(raw, known, fallback = 'Text') {
  const name = String(raw ?? '').trim().replace(/[\/\\:\u0000-\u001f]/g, '-') || fallback;
  return known(name) || MARKDOWN_EXT.includes(extOf(name)) ? name : `${name}.txt`;
}

/** A new whiteboard's file name from what the user typed. */
export function drawingName(raw, fallback = 'Whiteboard') {
  const name = String(raw ?? '').trim().replace(/[\/\\:\u0000-\u001f]/g, '-') || fallback;
  return extOf(name) === 'excalidraw' ? name : `${name}.excalidraw`;
}

/**
 * Which editor opens `name`, and how: the frame's origin, the message key, the
 * format Save writes, and the extra exports offered in the toolbar.
 */
export function editorFor(name, { editorUrl, drawUrl } = {}) {
  if (SHEET_EXT.includes(extOf(name))) {
    return { kind: 'sheet', key: 'konbisheet', origin: editorOrigin(drawUrl, DEFAULT_DRAW_URL), page: '/sheet.html', save: 'xlsx', exports: [] };
  }
  if (DRAW_EXT.includes(extOf(name))) {
    return { kind: 'draw', key: 'konbidraw', origin: editorOrigin(drawUrl, DEFAULT_DRAW_URL), page: '/?embed=1', save: 'excalidraw', exports: ['png', 'svg'] };
  }
  if (MARKDOWN_EXT.includes(extOf(name))) {
    return { kind: 'markdown', key: 'konbimd', origin: editorOrigin(drawUrl, DEFAULT_DRAW_URL), page: '/md.html', save: 'md', exports: [] };
  }
  return { kind: 'docs', key: 'edentext', origin: editorOrigin(editorUrl), page: '/?embed=1', save: saveFormat(name), exports: ['pdf'] };
}

/**
 * Talks to one EdenText frame: requests with ids and their replies, events
 * (ready, dirty, saveRequest, warning). `post` sends to the frame.
 */
export function createEditorChannel(post, onEvent, key = 'edentext') {
  let next = 1;
  const pending = new Map();
  return {
    request(msg, transfer) {
      const id = `r${next++}`;
      return new Promise((resolve, reject) => {
        pending.set(id, { resolve, reject });
        post({ [key]: 1, id, ...msg }, transfer);
      });
    },
    /** Feed every message from the frame here. */
    receive(data) {
      if (!data || data[key] !== 1) return;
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
