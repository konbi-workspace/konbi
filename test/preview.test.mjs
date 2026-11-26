import { describe, it, expect } from 'vitest';
import { previewKind, canPreview, decodeText, looksBinary, tooBig, imageType } from '../src/lib/preview.js';
import { parseRoute, viewPath } from '../src/lib/routes.js';
import { renderToStaticMarkup } from 'react-dom/server';
import { createElement as h } from 'react';
import { markdownElements } from '../src/lib/markdown.js';
const renderMarkdown = (s) => renderToStaticMarkup(h('div', null, markdownElements(s)));

describe('preview', () => {
  it('knows the kinds', () => {
    expect(previewKind('notes.md')).toBe('markdown');
    expect(previewKind('a.TXT')).toBe('text');
    expect(previewKind('Dockerfile')).toBe('text');
    expect(previewKind('photo.JPEG')).toBe('image');
    expect(previewKind('doc.pdf')).toBe('pdf');
    expect(previewKind('a.docx')).toBe(null);
    expect(canPreview({ name: 'x.md', isDir: true })).toBe(false);
    expect(imageType('a.svg')).toBe('image/svg+xml');
  });
  it('decodes text', () => {
    expect(decodeText(new Uint8Array([0xef, 0xbb, 0xbf, 0x68, 0xc3, 0xa9]))).toBe('hé');
    expect(decodeText(new Uint8Array([0x68, 0xe9]))).toBe('hé');   // Latin-1
    expect(looksBinary(new Uint8Array([1, 0, 2]))).toBe(true);
    expect(looksBinary(new TextEncoder().encode('ok'))).toBe(false);
    expect(tooBig('text', 30 * 1024 * 1024)).toBe(true);
    expect(tooBig('image', 1000)).toBe(false);
  });
  it('routes ~view', () => {
    expect(viewPath('/a/b c.md')).toBe('~view/a/b c.md');
    expect(parseRoute('~view/a/b.md')).toEqual({ kind: 'view', target: '/a/b.md' });
    expect(parseRoute('~view/')).toEqual({ kind: 'files', target: '/' });
  });
  it('renders Markdown safely', () => {
    const html = renderMarkdown('# Hi\n\n[x](https://e.x) <img src=x onerror=alert(1)><script>alert(1)</script>\n\n| a | b |\n|---|---|\n| 1 | 2 |');
    expect(html).toContain('<h1');
    expect(html).toContain('target="_blank"');
    expect(html).toContain('<table');
    expect(html).not.toContain('<img src="x"');
    expect(html).not.toContain('<script');
    expect(renderMarkdown('[a](javascript:alert(1))')).not.toContain('href');
    expect(renderMarkdown('- [x] done\n- b')).toContain('checkbox');
  });
});
