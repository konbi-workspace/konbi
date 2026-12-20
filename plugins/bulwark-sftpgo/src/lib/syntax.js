// Which language a text file is coloured as, and how it is indented. Markdown has its own
// editor (documents.js); a kind not listed here is edited without colours.

import { LanguageSupport, StreamLanguage } from '@codemirror/language';
import { css } from '@codemirror/lang-css';
import { html } from '@codemirror/lang-html';
import { javascript } from '@codemirror/lang-javascript';
import { json } from '@codemirror/lang-json';
import { python } from '@codemirror/lang-python';
import { sql } from '@codemirror/lang-sql';
import { xml } from '@codemirror/lang-xml';
import { yaml } from '@codemirror/lang-yaml';
import { c, cpp, csharp, java, kotlin } from '@codemirror/legacy-modes/mode/clike';
import { sCSS } from '@codemirror/legacy-modes/mode/css';
import { diff } from '@codemirror/legacy-modes/mode/diff';
import { dockerFile } from '@codemirror/legacy-modes/mode/dockerfile';
import { go } from '@codemirror/legacy-modes/mode/go';
import { lua } from '@codemirror/legacy-modes/mode/lua';
import { perl } from '@codemirror/legacy-modes/mode/perl';
import { properties } from '@codemirror/legacy-modes/mode/properties';
import { ruby } from '@codemirror/legacy-modes/mode/ruby';
import { rust } from '@codemirror/legacy-modes/mode/rust';
import { shell } from '@codemirror/legacy-modes/mode/shell';
import { swift } from '@codemirror/legacy-modes/mode/swift';
import { toml } from '@codemirror/legacy-modes/mode/toml';

const stream = (mode) => () => new LanguageSupport(StreamLanguage.define(mode));

const LANGUAGES = [
  ['html', ['html', 'htm', 'vue', 'svelte'], () => html()],
  ['css', ['css'], () => css()],
  ['scss', ['scss'], stream(sCSS)],
  ['javascript', ['js', 'mjs', 'cjs'], () => javascript()],
  ['jsx', ['jsx'], () => javascript({ jsx: true })],
  ['typescript', ['ts'], () => javascript({ typescript: true })],
  ['tsx', ['tsx'], () => javascript({ typescript: true, jsx: true })],
  ['json', ['json', 'jsonl'], () => json()],
  ['yaml', ['yaml', 'yml'], () => yaml()],
  ['toml', ['toml'], stream(toml)],
  ['xml', ['xml', 'svg'], () => xml()],
  ['python', ['py'], () => python()],
  ['sql', ['sql'], () => sql()],
  ['shell', ['sh', 'bash', 'zsh'], stream(shell)],
  ['properties', ['ini', 'conf', 'cfg', 'env', 'gitignore'], stream(properties)],
  ['dockerfile', ['dockerfile'], stream(dockerFile)],
  ['diff', ['diff', 'patch'], stream(diff)],
  ['go', ['go'], stream(go)],
  ['ruby', ['rb'], stream(ruby)],
  ['rust', ['rs'], stream(rust)],
  ['lua', ['lua'], stream(lua)],
  ['perl', ['pl'], stream(perl)],
  ['swift', ['swift'], stream(swift)],
  ['c', ['c', 'h'], stream(c)],
  ['cpp', ['cpp', 'hpp'], stream(cpp)],
  ['csharp', ['cs'], stream(csharp)],
  ['java', ['java'], stream(java)],
  ['kotlin', ['kt'], stream(kotlin)],
];

/** {id, load} for a file name, or null: by its extension, or the whole name (Dockerfile). */
export function languageOf(name) {
  const bare = String(name ?? '').toLowerCase().split('/').pop();
  const ext = bare.includes('.') ? bare.slice(bare.lastIndexOf('.') + 1) : bare;
  const found = LANGUAGES.find(([, extensions]) => extensions.includes(ext));
  return found ? { id: found[0], load: found[2] } : null;
}

/** HTML and XML may be templates (Hugo's, Go's): their {{ ... }} are coloured too. */
export const hasTemplates = (name) => ['html', 'xml'].includes(languageOf(name)?.id);

/** One level of indentation: as the file already does it, else two spaces (Python four). */
export function indentOf(text, name) {
  const head = String(text).slice(0, 20000);
  if (/^\t/m.test(head)) return '\t';
  const widths = [...head.matchAll(/^( {2,8})(?=[^\s*])/gm)].map((m) => m[1].length);
  if (widths.length) return ' '.repeat(Math.min(...widths));
  return languageOf(name)?.id === 'python' ? '    ' : '  ';
}

/** The line ending to write back: the file's own. */
export const lineEnding = (text) => (String(text).includes('\r\n') ? '\r\n' : '\n');
