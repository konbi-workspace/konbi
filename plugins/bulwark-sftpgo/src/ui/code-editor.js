// The text editor: CodeMirror 6 with syntax colours, line numbers, folding, bracket
// matching and find & replace (Ctrl+F). It takes the webmail's colours, and follows its
// light or dark theme. Used by viewer-view.js.

import { createElement as h, useEffect, useRef } from 'react';
import { EditorState } from '@codemirror/state';
import { Decoration, EditorView, MatchDecorator, ViewPlugin, drawSelection, highlightActiveLine, highlightActiveLineGutter, highlightSpecialChars, keymap, lineNumbers } from '@codemirror/view';
import { defaultKeymap, history, historyKeymap, indentWithTab } from '@codemirror/commands';
import { HighlightStyle, bracketMatching, foldGutter, foldKeymap, indentOnInput, indentUnit, syntaxHighlighting } from '@codemirror/language';
import { highlightSelectionMatches, openSearchPanel, search, searchKeymap } from '@codemirror/search';
import { closeBrackets, closeBracketsKeymap, completionKeymap, autocompletion } from '@codemirror/autocomplete';
import { tags as t } from '@lezer/highlight';
import { hasTemplates, indentOf, languageOf, lineEnding } from '../lib/syntax.js';
import '../lib/third-party.js';

const colours = HighlightStyle.define([
  { tag: [t.keyword, t.modifier, t.operatorKeyword], color: 'var(--code-keyword)' },
  { tag: [t.string, t.special(t.string), t.regexp, t.inserted], color: 'var(--code-string)' },
  { tag: [t.number, t.bool, t.null, t.atom], color: 'var(--code-number)' },
  { tag: [t.comment, t.meta, t.documentMeta], color: 'var(--code-comment)', fontStyle: 'italic' },
  { tag: [t.tagName, t.heading, t.deleted], color: 'var(--code-tag)' },
  { tag: [t.attributeName, t.propertyName, t.definition(t.propertyName)], color: 'var(--code-name)' },
  { tag: [t.function(t.variableName), t.function(t.propertyName), t.className, t.typeName], color: 'var(--code-type)' },
  { tag: t.invalid, color: 'var(--code-tag)', textDecoration: 'underline wavy' },
]);

const soft = (percent) => `color-mix(in srgb, var(--color-primary) ${percent}%, transparent)`;
const theme = EditorView.theme({
  '&': { flex: '1', minHeight: '0', background: 'var(--color-background)', color: 'var(--color-foreground)', fontSize: '13px',
    '--code-keyword': '#8250df', '--code-string': '#0a6b3d', '--code-number': '#0550ae', '--code-comment': '#6e7781',
    '--code-tag': '#b3261e', '--code-name': '#0a5db3', '--code-type': '#953800', '--code-template': '#9a2f86' },
  '.dark &': { '--code-keyword': '#c4a1ff', '--code-string': '#8fd6a6', '--code-number': '#79c0ff', '--code-comment': '#8b95a5',
    '--code-tag': '#ff8f85', '--code-name': '#9cc9ff', '--code-type': '#ffb77c', '--code-template': '#f0a0e0' },
  '&.cm-focused': { outline: 'none' },
  '.cm-scroller': { fontFamily: 'ui-monospace, SFMono-Regular, Menlo, Consolas, monospace', lineHeight: '1.55' },
  '.cm-content': { padding: '8px 0', caretColor: 'var(--color-foreground)' },
  '.cm-cursor, .cm-dropCursor': { borderLeftColor: 'var(--color-foreground)' },
  '.cm-gutters': { background: 'var(--color-background)', color: 'var(--code-comment)', border: 'none', borderRight: '1px solid var(--color-border)' },
  '.cm-activeLine': { backgroundColor: soft(7) },
  '.cm-activeLineGutter': { backgroundColor: soft(14), color: 'var(--color-foreground)' },
  '&.cm-focused > .cm-scroller > .cm-selectionLayer .cm-selectionBackground, .cm-selectionBackground, .cm-content ::selection': { background: soft(30) },
  '.cm-selectionMatch': { backgroundColor: soft(16) },
  '&.cm-focused .cm-matchingBracket': { backgroundColor: soft(28), outline: 'none' },
  '.cm-searchMatch': { backgroundColor: 'rgba(234, 179, 8, 0.3)' },
  '.cm-searchMatch-selected': { backgroundColor: 'rgba(234, 179, 8, 0.6)' },
  '.cm-panels': { background: 'var(--color-muted)', color: 'var(--color-foreground)' },
  '.cm-panels-top': { borderBottom: '1px solid var(--color-border)' },
  '.cm-panel input, .cm-panel button': { background: 'var(--color-background)', color: 'var(--color-foreground)', border: '1px solid var(--color-border)', borderRadius: '6px', backgroundImage: 'none' },
  '.cm-foldPlaceholder': { background: 'var(--color-muted)', border: '1px solid var(--color-border)', color: 'var(--code-comment)' },
  '.cm-tooltip': { background: 'var(--color-background)', color: 'var(--color-foreground)', border: '1px solid var(--color-border)' },
  '.cm-template, .cm-template *': { color: 'var(--code-template)', fontStyle: 'normal' },
  '.cm-template-word, .cm-template-word *': { fontWeight: '700' },
  '.cm-template-comment, .cm-template-comment *': { color: 'var(--code-comment)', fontStyle: 'italic' },
});

// Template actions ({{ ... }} on one line) over whatever the HTML around them is.
const action = Decoration.mark({ class: 'cm-template' });
const remark = Decoration.mark({ class: 'cm-template-comment' });
const word = Decoration.mark({ class: 'cm-template-word' });
const matcher = new MatchDecorator({
  regexp: /\{\{.*?\}\}/g,
  decorate: (add, from, to, match) => {
    const text = match[0];
    if (/^\{\{-?\s*\/\*/.test(text)) { add(from, to, remark); return; }
    add(from, to, action);
    const first = /^(\{\{-?\s*)(if|else if|else|end|range|with|define|block|template|partial|partialCached|return|break|continue)\b/.exec(text);
    if (first) add(from + first[1].length, from + first[0].length, word);
  },
});
const templates = ViewPlugin.fromClass(class {
  constructor(view) { this.marks = matcher.createDeco(view); }
  update(update) { this.marks = matcher.updateDeco(update, this.marks); }
}, { decorations: (v) => v.marks });

// CodeMirror's own words, from the plugin's translations.
const PHRASES = { Find: 'find', Replace: 'replaceWith', next: 'next', previous: 'previous', all: 'all', 'match case': 'case',
  regexp: 'regexp', 'by word': 'word', replace: 'replace', 'replace all': 'replaceAll', close: 'close' };

// `onView`: given the editor, for a toolbar button (find); null when it goes.
export function CodeEditor({ api, name, value, onChange, readOnly, onView }) {
  const host = useRef(null);
  const view = useRef(null);
  const eol = useRef('\n');
  const emit = useRef(onChange); emit.current = onChange;
  const text = useRef(value);

  useEffect(() => {
    eol.current = lineEnding(value);
    text.current = value;
    const unit = indentOf(value, name);
    const language = languageOf(name);
    const phrases = Object.fromEntries(Object.entries(PHRASES).map(([english, key]) => [english, api.i18n.t(`code.${key}`)]));
    view.current = new EditorView({
      parent: host.current,
      state: EditorState.create({
        doc: value,
        extensions: [
          lineNumbers(), foldGutter(), highlightSpecialChars(), history(), drawSelection(), indentOnInput(), bracketMatching(),
          closeBrackets(), autocompletion(), highlightActiveLine(), highlightActiveLineGutter(), highlightSelectionMatches(),
          search({ top: true }), EditorView.lineWrapping, syntaxHighlighting(colours), theme,
          language ? language.load() : [], hasTemplates(name) ? templates : [],
          indentUnit.of(unit), EditorState.tabSize.of(4), EditorState.phrases.of(phrases),
          EditorState.readOnly.of(!!readOnly),
          // Tab indents; Escape, then Tab, leaves the editor.
          keymap.of([...closeBracketsKeymap, ...defaultKeymap, ...searchKeymap, ...historyKeymap, ...foldKeymap, ...completionKeymap, indentWithTab]),
          EditorView.contentAttributes.of({ 'aria-label': name, spellcheck: 'false', autocapitalize: 'off' }),
          EditorView.updateListener.of((update) => {
            if (!update.docChanged) return;
            text.current = update.state.doc.sliceString(0, update.state.doc.length, eol.current);
            emit.current?.(text.current);
          }),
        ],
      }),
    });
    onView?.(view.current);
    return () => { onView?.(null); view.current.destroy(); view.current = null; };
  }, [name, readOnly]);

  // A text that didn't come from typing here (the file read again) replaces what is shown.
  useEffect(() => {
    const v = view.current;
    if (!v || value === text.current) return;
    eol.current = lineEnding(value);
    v.dispatch({ changes: { from: 0, to: v.state.doc.length, insert: value } });
  }, [value]);

  return h('div', { ref: host, 'data-testid': 'drive-text-editor', style: { flex: 1, minHeight: 0, display: 'flex', flexDirection: 'column' } });
}

export const find = (view) => { if (view) openSearchPanel(view); };
