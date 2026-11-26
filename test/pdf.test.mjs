import { describe, it, expect } from 'vitest';
import { deflateRawSync } from 'node:zlib';
import { PDF_TOOLS, canConvert, convertRequest, createPdfClient, dispositionName, isPdf, multipart, resultName, toolById, unzip } from '../src/lib/pdf.js';

/** A zip with one stored and one deflated entry. */
function zipOf(files) {
  const enc = new TextEncoder();
  const locals = []; const centrals = []; let offset = 0;
  for (const [i, [name, text]] of files.entries()) {
    const raw = enc.encode(text); const method = i % 2 ? 8 : 0;
    const data = method ? new Uint8Array(deflateRawSync(raw)) : raw; const n = enc.encode(name);
    const lh = new DataView(new ArrayBuffer(30));
    lh.setUint32(0, 0x04034b50, true); lh.setUint16(8, method, true); lh.setUint32(18, data.length, true); lh.setUint32(22, raw.length, true); lh.setUint16(26, n.length, true);
    const ch = new DataView(new ArrayBuffer(46));
    ch.setUint32(0, 0x02014b50, true); ch.setUint16(10, method, true); ch.setUint32(20, data.length, true); ch.setUint32(24, raw.length, true); ch.setUint16(28, n.length, true); ch.setUint32(42, offset, true);
    locals.push(new Uint8Array(lh.buffer), n, data); centrals.push(new Uint8Array(ch.buffer), n);
    offset += 30 + n.length + data.length;
  }
  const cdSize = centrals.reduce((s, c) => s + c.length, 0);
  const end = new DataView(new ArrayBuffer(22));
  end.setUint32(0, 0x06054b50, true); end.setUint16(8, files.length, true); end.setUint16(10, files.length, true); end.setUint32(12, cdSize, true); end.setUint32(16, offset, true);
  const parts = [...locals, ...centrals, new Uint8Array(end.buffer)];
  const out = new Uint8Array(parts.reduce((s, p) => s + p.length, 0)); let at = 0;
  for (const p of parts) { out.set(p, at); at += p.length; }
  return out;
}

describe('pdf tools', () => {
  it('knows PDFs and what converts', () => {
    expect(isPdf({ name: 'a.PDF' })).toBe(true);
    expect(canConvert({ name: 'a.docx' })).toBe(true);
    expect(canConvert({ name: 'a.jpg' })).toBe(true);
    expect(canConvert({ name: 'a.zip' })).toBe(false);
    expect(convertRequest('x.png').endpoint).toBe('/api/v1/convert/img/pdf');
    expect(convertRequest('x.xlsx').endpoint).toBe('/api/v1/convert/file/pdf');
  });
  it('names results next to the original', () => {
    expect(resultName('Report.pdf', 'compressed')).toBe('Report (compressed).pdf');
    expect(resultName('Letter.docx')).toBe('Letter.pdf');
  });
  it('builds multipart bodies with files and fields', () => {
    const { body, contentType } = multipart([{ name: 'fileInput', file: { name: 'a"b.pdf', type: 'application/pdf', bytes: new Uint8Array([1, 2]) } }, { name: 'angle', value: '90' }], 'XX');
    expect(contentType).toBe('multipart/form-data; boundary=XX');
    const text = new TextDecoder('latin1').decode(body);
    expect(text).toContain('name="fileInput"; filename="a_b.pdf"\r\nContent-Type: application/pdf\r\n\r\n\u0001\u0002\r\n');
    expect(text).toContain('name="angle"\r\n\r\n90\r\n');
    expect(text.endsWith('--XX--\r\n')).toBe(true);
  });
  it('reads file names from Content-Disposition', () => {
    expect(dispositionName('form-data; name="attachment"; filename="t_Optimized.pdf"')).toBe('t_Optimized.pdf');
    expect(dispositionName("attachment; filename*=UTF-8''r%C3%A9sum%C3%A9.pdf")).toBe('résumé.pdf');
  });
  it('unzips split results (stored and deflated)', async () => {
    const parts = await unzip(zipOf([['a_1.pdf', 'one'], ['dir/a_2.pdf', 'two two two two']]));
    expect(parts.map((p) => [p.name, new TextDecoder().decode(p.bytes)])).toEqual([['a_1.pdf', 'one'], ['a_2.pdf', 'two two two two']]);
  });
  it('checks tool options', () => {
    expect(toolById('removePages').valid({ pages: '2, 5-7' })).toBe(true);
    expect(toolById('removePages').valid({ pages: 'two' })).toBe(false);
    expect(toolById('protect').valid({ password: 'abc' })).toBe(false);
    expect(PDF_TOOLS.every((x) => Array.isArray(x.fields(x.defaults)))).toBe(true);
  });
  it('sends through the stirling credential and maps errors', async () => {
    const calls = [];
    const reply = { status: 200, headers: { 'content-type': 'application/pdf', 'content-disposition': 'attachment; filename="x.pdf"' }, body: new Uint8Array([37, 80]).buffer };
    const api = { proxy: { fetch: async (cred, url, init) => { calls.push([cred, url, init.headers['Content-Type'].split(';')[0]]); return reply; } } };
    const out = await createPdfClient(api, 'http://stirling-pdf:8080/').run('/api/v1/general/rotate-pdf', [{ name: 'a.pdf', bytes: new Uint8Array([1]) }], [['angle', '90']]);
    expect(calls).toEqual([['stirling', 'http://stirling-pdf:8080/api/v1/general/rotate-pdf', 'multipart/form-data']]);
    expect(out.filename).toBe('x.pdf');
    const deny = { proxy: { fetch: async () => ({ status: 401, headers: {}, body: new ArrayBuffer(0) }) } };
    await expect(createPdfClient(deny, 'http://s').run('/x', [])).rejects.toMatchObject({ code: 'pdf_off' });
    const none = { proxy: { fetch: async () => ({ proxyError: 'no_credential' }) } };
    await expect(createPdfClient(none, 'http://s').run('/x', [])).rejects.toMatchObject({ code: 'pdf_off' });
    await expect(createPdfClient(api, '').run('/x', [])).rejects.toMatchObject({ code: 'pdf_off' });
    const pw = { proxy: { fetch: async () => ({ status: 500, headers: {}, body: new TextEncoder().encode('{"message":"Password required"}').buffer }) } };
    await expect(createPdfClient(pw, 'http://s').run('/x', [])).rejects.toMatchObject({ code: 'pdf_password' });
  });
});
