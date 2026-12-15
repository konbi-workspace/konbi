import { describe, it, expect } from 'vitest';
import { isPdf, shrinkError, shrinkPdf } from '../src/lib/shrink.js';

const asking = { path: '/a.pdf', level: 'medium', word: 'small' };
const now = { sleep: async () => {} };
const service = (states, asked = { job: 'j1' }) => ({ shrink: async () => asked, shrinkState: async () => { const s = states.shift(); if (s instanceof Error) throw s; return s; } });

describe('reducing a PDF', () => {
  it('is offered for PDFs only', () => {
    expect([isPdf({ name: 'A.PDF' }), isPdf({ name: 'a.txt' }), isPdf({ name: 'x.pdf', isDir: true }), isPdf(null)]).toEqual([true, false, false, false]);
  });
  it('waits for the copy, through a lost answer', async () => {
    const s = service([{ state: 'queued' }, new Error('network'), { state: 'working' }, { state: 'done', result: '/a (small).pdf', before: 9, after: 3 }]);
    expect(await shrinkPdf(s, asking, now)).toEqual({ result: '/a (small).pdf', before: 9, after: 3 });
  });
  it('gives the reason it failed', async () => {
    await expect(shrinkPdf(service([{ state: 'failed', error: 'damaged' }]), asking, now)).rejects.toMatchObject({ reason: 'damaged' });
    await expect(shrinkPdf(service([], { error: 'one at a time' }), asking, now)).rejects.toMatchObject({ reason: 'one at a time' });
    await expect(shrinkPdf(null, asking, now)).rejects.toMatchObject({ reason: 'unavailable' });
    expect(shrinkError('too large')).toBe('pdf.error.tooLarge');
    expect(shrinkError('upstream')).toBe('pdf.error.failed');
  });
  it('stops waiting once the dialog is closed', async () => {
    expect(await shrinkPdf(service([]), asking, { ...now, live: () => false })).toBeNull();
  });
});
