import { describe, expect, it } from 'vitest';
import { PDF_START, foundText, pdfLink, pdfState, typedPage } from '../src/lib/pdf-view.js';

const t = (key, values) => (key === 'view.pdfFound' ? `${values.current} of ${values.total}` : key);

describe('the viewer\'s messages', () => {
  const open = pdfState(PDF_START, { type: 'state', page: 2, pages: 9, percent: 142, fit: 'page-width' });
  it('where it is', () => expect(open).toMatchObject({ ready: true, page: 2, pages: 9, percent: 142, fit: 'page-width' }));
  it('a zoom of my own fits nothing', () => expect(pdfState(open, { type: 'state', page: 2, pages: 9, percent: 200, fit: null }).fit).toBe(null));
  it('what a search found', () => expect(pdfState(open, { type: 'found', current: 1, total: 4, state: 'found' }).found).toEqual({ current: 1, total: 4, state: 'found' }));
  it('why it didn\'t open', () => {
    expect(pdfState(PDF_START, { type: 'reply', ok: false, password: true }).failed).toBe('view.pdfPassword');
    expect(pdfState(PDF_START, { type: 'reply', ok: false }).failed).toBe('view.pdfFailed');
    expect(pdfState(open, { type: 'reply', ok: true })).toBe(open);
  });
});
describe('page numbers', () => {
  it('stay in the document', () => { expect(typedPage(' 3 ', 9)).toBe(3); expect(typedPage('40', 9)).toBe(9); expect(typedPage('0', 9)).toBe(1); });
  it('nothing else', () => { expect(typedPage('two', 9)).toBe(null); expect(typedPage('', 9)).toBe(null); expect(typedPage('3', 0)).toBe(null); });
});
describe('search note', () => {
  it('counts, or says there is none', () => {
    expect(foundText(t, 'beam', { current: 2, total: 5, state: 'found' })).toBe('2 of 5');
    expect(foundText(t, 'beam', { current: 0, total: 0, state: 'none' })).toBe('view.pdfNoMatch');
  });
  it('quiet before there is an answer', () => { expect(foundText(t, '  ', { total: 0, state: 'none' })).toBe(''); expect(foundText(t, 'a', null)).toBe(''); expect(foundText(t, 'a', { total: 0, state: 'pending' })).toBe(''); });
});
describe('links of a document', () => {
  it('web pages and mail addresses', () => { expect(pdfLink('https://example.com/a')).toEqual({ web: 'https://example.com/a' }); expect(pdfLink('mailto:claire%40example.com?subject=x')).toEqual({ mail: 'claire@example.com' }); });
  it('nothing else', () => { for (const url of ['javascript:alert(1)', 'file:///etc/passwd', 'data:text/html,x', 'mailto:', 'mailto:a@b.test,c@d.test', 'page.html', '']) expect(pdfLink(url)).toBe(null); });
});
