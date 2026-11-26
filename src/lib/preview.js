// What Drive can show in place: text (editable), Markdown (rendered, editable),
// pictures, PDFs (konbi PDF viewer, pdf.js). See ui/viewer-view.js.

const ext = (name) => (/\.([^./]+)$/.exec(String(name || '').toLowerCase()) || [])[1] || '';

export const IMAGE_EXT = new Set(['png', 'jpg', 'jpeg', 'gif', 'webp', 'svg', 'bmp', 'avif', 'ico']);
export const MARKDOWN_EXT = new Set(['md', 'markdown', 'mdown', 'mkd']);
export const TEXT_EXT = new Set([
  'txt', 'text', 'log', 'csv', 'tsv', 'json', 'jsonl', 'xml', 'yaml', 'yml', 'toml', 'ini', 'conf', 'cfg', 'env',
  'html', 'htm', 'css', 'scss', 'js', 'mjs', 'cjs', 'jsx', 'ts', 'tsx', 'py', 'rb', 'go', 'rs', 'java', 'kt', 'c', 'h',
  'cpp', 'hpp', 'cs', 'php', 'sh', 'bash', 'zsh', 'sql', 'lua', 'pl', 'r', 'swift', 'vue', 'svelte', 'tex', 'srt',
  'vtt', 'ics', 'vcf', 'diff', 'patch', 'gitignore', 'dockerfile', 'makefile', 'rst', 'adoc', 'org',
]);
// Bigger than this, text is shown read-only (a textarea of tens of MB is unusable).
export const TEXT_EDIT_LIMIT = 2 * 1024 * 1024;
export const TEXT_VIEW_LIMIT = 20 * 1024 * 1024;
export const IMAGE_LIMIT = 50 * 1024 * 1024;
export const PDF_LIMIT = 200 * 1024 * 1024;

const MIME = { png: 'image/png', jpg: 'image/jpeg', jpeg: 'image/jpeg', gif: 'image/gif', webp: 'image/webp',
  svg: 'image/svg+xml', bmp: 'image/bmp', avif: 'image/avif', ico: 'image/x-icon' };

/** 'markdown' | 'text' | 'image' | 'pdf' | null for an entry or a name. */
export function previewKind(entry) {
  const name = typeof entry === 'string' ? entry : entry?.name;
  if (!name || (typeof entry === 'object' && entry?.isDir)) return null;
  const e = ext(name);
  const bare = String(name).toLowerCase();
  if (MARKDOWN_EXT.has(e)) return 'markdown';
  if (IMAGE_EXT.has(e)) return 'image';
  if (e === 'pdf') return 'pdf';
  if (TEXT_EXT.has(e) || ['dockerfile', 'makefile', 'readme', 'license', 'changelog'].includes(bare)) return 'text';
  return null;
}

export const canPreview = (entry) => previewKind(entry) !== null;
export const imageType = (name) => MIME[ext(name)] || 'application/octet-stream';

/** Too big to open in place for its kind. */
export function tooBig(kind, size) {
  const limit = { text: TEXT_VIEW_LIMIT, markdown: TEXT_VIEW_LIMIT, image: IMAGE_LIMIT, pdf: PDF_LIMIT }[kind];
  return !!limit && Number(size) > limit;
}

/** Decode file bytes as text: UTF-8 (BOM dropped), or Latin-1 when it isn't valid UTF-8. */
export function decodeText(bytes) {
  const u8 = bytes instanceof Uint8Array ? bytes : new Uint8Array(bytes);
  try { return new TextDecoder('utf-8', { fatal: true }).decode(u8).replace(/^﻿/, ''); }
  catch { return new TextDecoder('latin1').decode(u8); }
}

/** Looks binary (NUL bytes in the first 8 KB): not shown as text. */
export function looksBinary(bytes) {
  const u8 = bytes instanceof Uint8Array ? bytes : new Uint8Array(bytes);
  const n = Math.min(u8.length, 8192);
  for (let i = 0; i < n; i++) if (u8[i] === 0) return true;
  return false;
}
