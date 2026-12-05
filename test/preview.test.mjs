import { describe, it, expect } from 'vitest';
import { previewKind, canPreview, decodeText, looksBinary, tooBig, imageType, mediaType } from '../src/lib/preview.js';
import { parseRoute, viewPath } from '../src/lib/routes.js';
import { editorFor, isEditable, markdownName } from '../src/lib/documents.js';

describe('preview', () => {
  it('knows the kinds', () => {
    expect(previewKind('a.TXT')).toBe('text');
    expect(previewKind('Dockerfile')).toBe('text');
    expect(previewKind('photo.JPEG')).toBe('image');
    expect(previewKind('doc.pdf')).toBe('pdf');
    expect(previewKind('a.docx')).toBe(null);
    expect(canPreview({ name: 'x.md', isDir: true })).toBe(false);
    expect(imageType('a.svg')).toBe('image/svg+xml');
    expect(previewKind('song.MP3')).toBe('audio');
    expect(previewKind('clip.mov')).toBe('video');
    expect(previewKind('main.ts')).toBe('text');
    expect(mediaType('clip.mov')).toBe('video/mp4');
    expect(mediaType('a.opus')).toBe('audio/ogg');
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
  it('opens Markdown in the Markdown editor', () => {
    expect(previewKind('notes.md')).toBe(null);
    expect(isEditable({ name: 'notes.md' })).toBe(true);
    expect(editorFor('a.MD', { drawUrl: 'https://draw.x' })).toMatchObject({ key: 'konbimd', origin: 'https://draw.x', page: '/md.html', save: 'md' });
    expect(editorFor('a.excalidraw').page).toBe('/?embed=1');
    expect(markdownName('Plan')).toBe('Plan.md');
    expect(markdownName('a/b.markdown')).toBe('a-b.markdown');
  });
});
