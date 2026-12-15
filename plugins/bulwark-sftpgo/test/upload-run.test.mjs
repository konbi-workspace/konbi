import { describe, expect, it } from 'vitest';
import { dropProps, isFileDrag, DRAG_TYPE } from '../src/lib/dnd.js';
import { sendDrop, sendFile, takeDrop } from '../src/lib/upload-run.js';

const fakeClient = (taken = []) => {
  const sent = []; const made = [];
  return { sent, made, names: async () => taken, upload: async (path, bytes) => { sent.push([path, bytes.byteLength]); }, mkdir: async (p) => { made.push(p); return p; } };
};
const file = (name, size = 3) => ({ name, size, arrayBuffer: async () => new ArrayBuffer(size) });
const drag = (types, extra = {}) => ({ dataTransfer: { types, dropEffect: '', files: [], items: [], getData: () => '', ...extra }, preventDefault() { this.prevented = true; }, stopPropagation() {}, currentTarget: { contains: () => false } });

describe('dropped files', () => {
  it('tells files from the computer from one of our items', () => {
    expect(isFileDrag(drag(['Files']))).toBe(true);
    expect(isFileDrag(drag([DRAG_TYPE, 'Files']))).toBe(false);
    expect(isFileDrag(drag(['text/plain']))).toBe(false);
  });
  it('a folder row takes files only when it is given the way', () => {
    const e = drag(['Files']); let got = null; let over = null;
    dropProps('/docs', () => {}, (v) => { over = v; }, (folder, ev) => { got = [folder, ev]; }).onDragOver(e);
    expect([e.prevented, e.dataTransfer.dropEffect, over]).toEqual([true, 'copy', '/docs']);
    const e2 = drag(['Files']);
    dropProps('/docs', () => {}, null, (folder, ev) => { got = [folder, ev]; }).onDrop(e2);
    expect(got[0]).toBe('/docs');
    const e3 = drag(['Files']);
    dropProps('/docs', () => {}).onDragOver(e3);               // no onFiles: ignored, the page's own handler may take it
    expect(e3.prevented).toBeUndefined();
  });
  it('a move still moves', () => {
    let moved = null; const e = drag([DRAG_TYPE], { getData: () => '/a/b.txt' });
    dropProps('/docs', (src, dst) => { moved = [src, dst]; }, null, () => { throw new Error('not files'); }).onDrop(e);
    expect(moved).toEqual(['/a/b.txt', '/docs']);
  });
  it('takes the files at once, or the entries when a folder came along', () => {
    const a = file('a'); expect(takeDrop({ files: [a] }, () => null).files).toEqual([a]);
    expect(takeDrop({ files: [] }, () => ['entry'])).toEqual({ entries: ['entry'] });
  });
  it('sends files one by one under free names', async () => {
    const c = fakeClient(['a.txt']);
    const out = await sendDrop(c, '/docs', { files: [file('a.txt'), file('b.txt', 5)] });
    expect(out).toEqual({ sent: 2, failed: [], skipped: 0 });
    expect(c.sent.map(([p]) => p)).toEqual(['/docs/a (2).txt', '/docs/b.txt']);
  });
  it('a file that fails does not stop the others', async () => {
    const c = fakeClient(); const upload = c.upload;
    c.upload = async (p, b, o) => { if (p.endsWith('bad.txt')) throw new Error('boom'); return upload(p, b, o); };
    const out = await sendDrop(c, '/', { files: [file('bad.txt'), file('ok.txt')] });
    expect([out.sent, out.failed.length, c.sent.length]).toEqual([1, 1, 1]);
  });
  it('refuses a file over the limit', async () => {
    await expect(sendFile(fakeClient(), '/', file('big.bin', 3 * 1024 * 1024 * 1024))).rejects.toMatchObject({ code: 'too_large_upload' });
  });
});
