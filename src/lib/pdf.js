// PDF tools with Stirling-PDF (its REST API, protocol of 3.x). The SFTPGo plugin is
// the host of the files: it reads them from SFTPGo, sends them to Stirling through
// Bulwark's proxy (admin credential "stirling": server and API key in the admin
// settings, never in the browser) and saves the result next to the original.

import { SftpgoError } from './errors.js';
import { baseName, joinPath, parentPath } from './paths.js';
import { extOf } from './documents.js';

export const CREDENTIAL = 'stirling';

const OFFICE = ['doc', 'docx', 'odt', 'rtf', 'txt', 'md', 'xls', 'xlsx', 'ods', 'csv', 'ppt', 'pptx', 'odp', 'html', 'htm'];
const IMAGES = ['png', 'jpg', 'jpeg', 'gif', 'webp', 'bmp', 'tif', 'tiff'];

export const isPdf = (entry) => !!entry && !entry.isDir && extOf(entry.name) === 'pdf';
/** A file Convert to PDF takes: office documents, text and pictures. */
export const canConvert = (entry) => !!entry && !entry.isDir && [...OFFICE, ...IMAGES].includes(extOf(entry.name));

/** OCR languages bundled in the stirling-pdf image (tesseract codes). */
export const OCR_LANGUAGES = ['eng', 'fra', 'deu', 'por', 'chi_sim'];

/**
 * The tools on a PDF, in menu order. `fields(options)` gives the form fields
 * Stirling wants besides the file; `name` the result's file name; `inPlace`
 * tools may replace the original instead of adding a file.
 */
export const PDF_TOOLS = [
  { id: 'compress', endpoint: '/api/v1/misc/compress-pdf', inPlace: true, suffix: 'compressed',
    defaults: { level: '4' },
    fields: (o) => [['optimizeLevel', o.level], ['grayscale', 'false'], ['linearize', 'false'], ['normalize', 'false']] },
  { id: 'rotate', endpoint: '/api/v1/general/rotate-pdf', inPlace: true, suffix: 'rotated',
    defaults: { angle: '90' }, fields: (o) => [['angle', o.angle]] },
  { id: 'merge', endpoint: '/api/v1/general/merge-pdfs', multi: true, suffix: 'merged',
    defaults: {}, fields: () => [['sortType', 'orderProvided'], ['removeCertSign', 'true']] },
  { id: 'split', endpoint: '/api/v1/general/split-by-size-or-count', zip: true,
    defaults: { pages: '1' }, fields: (o) => [['splitType', '1'], ['splitValue', String(o.pages)]] },
  { id: 'removePages', endpoint: '/api/v1/general/remove-pages', inPlace: true, suffix: 'pages removed',
    defaults: { pages: '' }, fields: (o) => [['pageNumbers', o.pages]], valid: (o) => /^\s*\d+(\s*-\s*\d+)?(\s*,\s*\d+(\s*-\s*\d+)?)*\s*$/.test(o.pages ?? '') },
  { id: 'pageNumbers', endpoint: '/api/v1/misc/add-page-numbers', inPlace: true, suffix: 'numbered',
    defaults: { position: '8' },
    fields: (o) => [['fontType', 'helvetica'], ['position', o.position], ['customMargin', 'medium'], ['pagesToNumber', 'all'], ['customText', '{n}']] },
  { id: 'watermark', endpoint: '/api/v1/security/add-watermark', inPlace: true, suffix: 'watermarked',
    defaults: { text: '' },
    fields: (o) => [['watermarkType', 'text'], ['watermarkText', o.text], ['fontSize', '40'], ['rotation', '45'], ['opacity', '0.3']],
    valid: (o) => !!String(o.text ?? '').trim() },
  { id: 'ocr', endpoint: '/api/v1/misc/ocr-pdf', inPlace: true, suffix: 'OCR',
    defaults: { language: 'eng' },
    fields: (o) => [['languages', o.language], ['ocrType', 'skip-text'], ['ocrRenderType', 'sandwich']] },
  { id: 'protect', endpoint: '/api/v1/security/add-password', inPlace: true, suffix: 'protected',
    defaults: { password: '' },
    fields: (o) => [['password', o.password], ['ownerPassword', o.password], ['keyLength', '256']],
    valid: (o) => String(o.password ?? '').length >= 4 },
  { id: 'unlock', endpoint: '/api/v1/security/remove-password', inPlace: true, suffix: 'unlocked',
    defaults: { password: '' }, fields: (o) => [['password', o.password]] },
];
export const toolById = (id) => PDF_TOOLS.find((tool) => tool.id === id);

/** Convert to PDF: pictures with img/pdf, everything else with LibreOffice (file/pdf). */
export function convertRequest(name) {
  return IMAGES.includes(extOf(name))
    ? { endpoint: '/api/v1/convert/img/pdf', fields: [['fitOption', 'maintainAspectRatio'], ['colorType', 'color'], ['autoRotate', 'false']] }
    : { endpoint: '/api/v1/convert/file/pdf', fields: [] };
}

const stem = (name) => String(name).replace(/\.[^.\/]+$/, '');
/** "Report.pdf" + "compressed" -> "Report (compressed).pdf"; convert: "Report.docx" -> "Report.pdf". */
export function resultName(name, suffix) {
  return suffix ? `${stem(name)} (${suffix}).pdf` : `${stem(name)}.pdf`;
}

/** multipart/form-data by hand: the proxy takes bytes and a Content-Type. */
export function multipart(parts, boundary = `----konbi${Math.random().toString(16).slice(2)}${Date.now()}`) {
  const enc = new TextEncoder();
  const chunks = [];
  const quote = (s) => String(s).replace(/["\r\n]/g, '_');
  for (const part of parts) {
    if (part.file) {
      chunks.push(enc.encode(`--${boundary}\r\nContent-Disposition: form-data; name="${quote(part.name)}"; filename="${quote(part.file.name)}"\r\nContent-Type: ${part.file.type || 'application/octet-stream'}\r\n\r\n`));
      chunks.push(part.file.bytes instanceof Uint8Array ? part.file.bytes : new Uint8Array(part.file.bytes));
      chunks.push(enc.encode('\r\n'));
    } else {
      chunks.push(enc.encode(`--${boundary}\r\nContent-Disposition: form-data; name="${quote(part.name)}"\r\n\r\n${part.value}\r\n`));
    }
  }
  chunks.push(enc.encode(`--${boundary}--\r\n`));
  const body = new Uint8Array(chunks.reduce((n, c) => n + c.byteLength, 0));
  let at = 0;
  for (const c of chunks) { body.set(c, at); at += c.byteLength; }
  return { body, contentType: `multipart/form-data; boundary=${boundary}` };
}

/** "attachment; filename=\"a.pdf\"" (or filename*=UTF-8''...) -> a.pdf */
export function dispositionName(header) {
  const h = String(header ?? '');
  const star = /filename\*\s*=\s*UTF-8''([^;]+)/i.exec(h);
  if (star) { try { return decodeURIComponent(star[1].trim()); } catch { /* fall back */ } }
  const plain = /filename\s*=\s*"?([^";]+)"?/i.exec(h);
  return plain ? plain[1].trim() : '';
}

/** The Stirling API through Bulwark's proxy. `origin` from the admin setting pdfUrl. */
export function createPdfClient(api, origin) {
  const base = String(origin || '').replace(/\/+$/, '');
  return {
    available: !!base,
    /** POST files and fields; returns { bytes, filename, type }. */
    async run(endpoint, files, fields = [], { signal } = {}) {
      if (!base) throw new SftpgoError('pdf_off');
      const parts = [
        ...files.map((file) => ({ name: 'fileInput', file })),
        ...fields.map(([name, value]) => ({ name, value })),
      ];
      const { body, contentType } = multipart(parts);
      let res;
      try {
        res = await api.proxy.fetch(CREDENTIAL, base + endpoint, { method: 'POST', headers: { 'Content-Type': contentType }, body, responseType: 'arraybuffer', signal });
      } catch (err) {
        if (signal?.aborted) throw new SftpgoError('cancelled');
        throw new SftpgoError('pdf_failed', { detail: err?.message || String(err) });
      }
      if (res?.proxyError) {
        if (res.proxyError === 'no_credential') throw new SftpgoError('pdf_off');
        if (res.proxyError === 'too_large') throw new SftpgoError('too_large');
        throw new SftpgoError('pdf_failed', { detail: res.proxyError });
      }
      const status = res?.status ?? 0;
      const header = (name) => res.headers?.[name] ?? res.headers?.get?.(name) ?? '';
      if (status === 401 || status === 403) throw new SftpgoError('pdf_off', { status });
      if (status < 200 || status >= 300) {
        let detail = '';
        try { const text = new TextDecoder().decode(res.body); detail = (JSON.parse(text).message || JSON.parse(text).error || '').slice(0, 200); } catch { /* none */ }
        if (/password/i.test(detail)) throw new SftpgoError('pdf_password', { status, detail });
        throw new SftpgoError('pdf_failed', { status, detail: detail || `HTTP ${status}` });
      }
      const bytes = res.body instanceof Uint8Array ? res.body : new Uint8Array(res.body ?? new ArrayBuffer(0));
      return { bytes, filename: dispositionName(header('content-disposition')), type: String(header('content-type')) };
    },
  };
}

/** Entries of a zip (stored or deflated), for split results. */
export async function unzip(bytes) {
  const data = bytes instanceof Uint8Array ? bytes : new Uint8Array(bytes);
  const view = new DataView(data.buffer, data.byteOffset, data.byteLength);
  let eocd = -1;
  for (let i = data.length - 22; i >= Math.max(0, data.length - 65557); i--) {
    if (view.getUint32(i, true) === 0x06054b50) { eocd = i; break; }
  }
  if (eocd < 0) throw new SftpgoError('pdf_failed', { detail: 'not a zip' });
  const count = view.getUint16(eocd + 10, true);
  let at = view.getUint32(eocd + 16, true);
  const out = [];
  const dec = new TextDecoder();
  for (let n = 0; n < count; n++) {
    if (view.getUint32(at, true) !== 0x02014b50) break;
    const method = view.getUint16(at + 10, true);
    const size = view.getUint32(at + 20, true);
    const nameLen = view.getUint16(at + 28, true);
    const extraLen = view.getUint16(at + 30, true);
    const commentLen = view.getUint16(at + 32, true);
    const local = view.getUint32(at + 42, true);
    const name = dec.decode(data.subarray(at + 46, at + 46 + nameLen));
    at += 46 + nameLen + extraLen + commentLen;
    if (name.endsWith('/')) continue;
    const start = local + 30 + view.getUint16(local + 26, true) + view.getUint16(local + 28, true);
    const raw = data.subarray(start, start + size);
    let content;
    if (method === 0) content = raw.slice();
    else if (method === 8) content = new Uint8Array(await new Response(new Blob([raw]).stream().pipeThrough(new DecompressionStream('deflate-raw'))).arrayBuffer());
    else throw new SftpgoError('pdf_failed', { detail: `zip method ${method}` });
    out.push({ name: baseName('/' + name), bytes: content });
  }
  return out;
}

/** Where a result goes: next to the original. */
export const resultFolder = (path) => parentPath(path);
export { joinPath };
