// @vitest-environment jsdom
import { createElement as h } from 'react';
import { cleanup, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { keyIntent } from '../src/lib/browse.js';
import { hasTemplates, indentOf, languageOf, lineEnding } from '../src/lib/syntax.js';
import { CodeEditor } from '../src/ui/code-editor.js';

afterEach(cleanup);
const api = { i18n: { t: (k) => k } };
function open(name, value, props = {}) {
  let view; const onChange = vi.fn();
  render(h(CodeEditor, { api, name, value, onChange, onView: (v) => { if (v) view = v; }, ...props }));
  return { view, onChange, shown: screen.getByTestId('drive-text-editor') };
}

describe('the text editor', () => {
  it('knows a file by its name', () => {
    expect([languageOf('a/hugo.TOML').id, languageOf('x.yml').id, languageOf('Dockerfile').id, languageOf('notes.txt')]).toEqual(['toml', 'yaml', 'dockerfile', null]);
    expect([hasTemplates('single.html'), hasTemplates('a.css')]).toEqual([true, false]);
    expect([indentOf('a\n    b\n        c', 'x.css'), indentOf('a\n\tb', 'x'), indentOf('', 'x.py'), indentOf('', 'x.js')]).toEqual(['    ', '\t', '    ', '  ']);
    expect([lineEnding('a\r\nb'), lineEnding('a\nb')]).toEqual(['\r\n', '\n']);
  });
  it('colours a Hugo template and gives back what is typed, with the file\'s line endings', () => {
    const { view, onChange, shown } = open('index.html', '<h1>{{ if .IsHome }}x{{ end }}</h1>\r\n<p>y</p>');
    expect(shown.querySelectorAll('.cm-template').length).toBe(2);
    expect(shown.querySelector('.cm-template-word').textContent).toBe('if');
    expect(shown.querySelector('.cm-line span[class]')).toBeTruthy();
    expect(onChange).not.toHaveBeenCalled();
    view.dispatch({ changes: { from: view.state.doc.length, insert: '!' } });
    expect(onChange).toHaveBeenLastCalledWith('<h1>{{ if .IsHome }}x{{ end }}</h1>\r\n<p>y</p>!');
  });
  it('keeps its keys to itself, and can be read-only', () => {
    const { view, shown } = open('a.css', 'a{}', { readOnly: true });
    expect(view.state.readOnly).toBe(true);
    expect(keyIntent({ key: 'ArrowDown', target: shown.querySelector('.cm-gutters') })).toBe(null);
    expect(keyIntent({ key: 'ArrowDown', target: document.body })).toBe('down');
  });
});
