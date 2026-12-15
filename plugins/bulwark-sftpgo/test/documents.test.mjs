import { textName } from '../src/lib/documents.js';
import { previewKind } from '../src/lib/preview.js';
import { describe, it, expect } from 'vitest';
import { createEditorChannel, documentName, editorOrigin, isDocument, saveFormat } from '../src/lib/documents.js';
import { editPath, parseRoute } from '../src/lib/routes.js';

describe('documents', () => {
  it('knows which files EdenText opens', () => {
    expect(isDocument({ name: 'a.DOCX' })).toBe(true);
    expect(isDocument({ name: 'b.odt' })).toBe(true);
    expect(isDocument({ name: 'c.pdf' })).toBe(false);
    expect(isDocument({ name: 'd.docx', isDir: true })).toBe(false);
  });
  it('saves in the file’s own format, templates as documents', () => {
    expect(saveFormat('x.odt')).toBe('odt');
    expect(saveFormat('x.ott')).toBe('odt');
    expect(saveFormat('x.dotx')).toBe('docx');
  });
  it('names new documents', () => {
    expect(documentName('Letter')).toBe('Letter.docx');
    expect(documentName('Notes.odt')).toBe('Notes.odt');
    expect(documentName('  ', 'Document')).toBe('Document.docx');
    expect(documentName('a/b:c')).toBe('a-b-c.docx');
  });
  it('accepts only an https editor origin', () => {
    expect(editorOrigin('https://docs.example.com/x')).toBe('https://docs.example.com');
    expect(editorOrigin('http://evil.test')).toBe('https://docs.dev.konbi.cc');
    expect(editorOrigin('')).toBe('https://docs.dev.konbi.cc');
  });
  it('matches replies to requests and passes events on', async () => {
    const sent = []; const events = [];
    const ch = createEditorChannel((m) => sent.push(m), (e) => events.push(e.type));
    const p = ch.request({ type: 'export', format: 'docx' });
    expect(sent[0]).toMatchObject({ edentext: 1, type: 'export', format: 'docx' });
    ch.receive({ edentext: 1, type: 'dirty', dirty: true });
    ch.receive({ edentext: 1, id: sent[0].id, bytes: 'B' });
    await expect(p).resolves.toMatchObject({ bytes: 'B' });
    const q = ch.request({ type: 'load' });
    ch.receive({ edentext: 1, id: sent[1].id, error: 'bad file' });
    await expect(q).rejects.toThrow('bad file');
    ch.receive({ foo: 1 });
    expect(events).toEqual(['dirty']);
  });
  it('routes ~edit/<path> to the editor', () => {
    expect(parseRoute('~edit/Projects/Letter.docx')).toEqual({ kind: 'edit', target: '/Projects/Letter.docx' });
    expect(parseRoute('~edit')).toEqual({ kind: 'files', target: '/' });
    expect(editPath('/Projects/Letter.docx')).toBe('~edit/Projects/Letter.docx');
  });
});

import { downloadAs, drawingName, editorFor, isDrawing, isEditable, isSheet, sheetName } from '../src/lib/documents.js';
describe('whiteboards', () => {
  it('names and kinds', () => {
    expect(drawingName('Plan')).toBe('Plan.excalidraw');
    expect(drawingName('a/b.excalidraw')).toBe('a-b.excalidraw');
    expect(isDrawing({ name: 'x.excalidraw' })).toBe(true);
    expect(isEditable({ name: 'x.docx' })).toBe(true);
  });
  it('picks the editor by extension', () => {
    expect(editorFor('x.excalidraw', {})).toMatchObject({ kind: 'draw', key: 'konbidraw', origin: 'https://draw.dev.konbi.cc', save: 'excalidraw' });
    expect(editorFor('x.odt', { editorUrl: 'https://docs.example.com/x' })).toMatchObject({ kind: 'docs', key: 'edentext', origin: 'https://docs.example.com', save: 'odt' });
  });
});

describe('spreadsheets', () => {
  it('opens .xlsx and .xlsm in konbi sheet, not .csv or old .xls', () => {
    expect(isSheet({ name: 'a.XLSX' })).toBe(true);
    expect(isSheet({ name: 'macros.xlsm' })).toBe(true);
    expect(isSheet({ name: 'a.csv' })).toBe(false);
    expect(isSheet({ name: 'old.xls' })).toBe(false);
    expect(isSheet({ name: 'folder.xlsx', isDir: true })).toBe(false);
    expect(isEditable({ name: 'a.xlsx' })).toBe(true);
    expect(editorFor('x.xlsx', { drawUrl: 'https://draw.example.com' })).toMatchObject({ kind: 'sheet', key: 'konbisheet', origin: 'https://draw.example.com', page: '/sheet.html' });
  });
  it('names new spreadsheets .xlsx', () => {
    expect(sheetName('Budget')).toBe('Budget.xlsx');
    expect(sheetName('Budget.xlsx')).toBe('Budget.xlsx');
    expect(sheetName('  ', 'Spreadsheet')).toBe('Spreadsheet.xlsx');
    expect(sheetName('a/b:c')).toBe('a-b-c.xlsx');
  });
  it('downloads only spreadsheet and text files, under a plain name', () => {
    expect(downloadAs('Budget.csv')).toEqual({ filename: 'Budget.csv', contentType: 'text/csv' });
    expect(downloadAs('../../x/Budget.xlsx').filename).toBe('Budget.xlsx');
    expect(downloadAs('page.html')).toBe(null);
    expect(downloadAs('run.exe')).toBe(null);
    expect(downloadAs(undefined)).toBe(null);
  });
});

describe('a new text file', () => {
  it('keeps an extension edited as text, else gets .txt', () => {
    const known = (n) => previewKind(n) === 'text';
    expect(['footer.html', 'hugo.toml', 'a.md', 'idea', 'photo.png', 'a/b.css', ''].map((n) => textName(n, known)))
      .toEqual(['footer.html', 'hugo.toml', 'a.md', 'idea.txt', 'photo.png.txt', 'a-b.css', 'Text.txt']);
  });
});
