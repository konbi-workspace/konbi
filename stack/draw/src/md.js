// konbi Markdown editor (Toast UI Editor 3.2), embedded by Drive. Same protocol as
// the whiteboard, key 'konbimd' (messages { konbimd: 1, id, type }):
//   host -> editor: init {locale, theme, name}, load {bytes, name}, new {name},
//                   export {format: 'md'|'html'} -> {bytes}, markSaved
//   editor -> host: ready, dirty {dirty}, saveRequest (Ctrl+S)
// Requests are answered with the same id ({ok:true, ...} or {error}).
import Editor from '@toast-ui/editor';
import '@toast-ui/editor/dist/toastui-editor.css';
import '@toast-ui/editor/dist/theme/toastui-editor-dark.css';
import '@toast-ui/editor/dist/i18n/de-de';
import '@toast-ui/editor/dist/i18n/fr-fr';

const KEY = 'konbimd';
const send = (msg, transfer) => window.parent.postMessage({ [KEY]: 1, ...msg }, '*', transfer || []);
const LANGS = { de: 'de-DE', fr: 'fr-FR' };
let editor = null, saved = '', dirty = false, loading = false;
let options = { theme: matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light', language: 'en-US' };

function decode(bytes) {
  const u8 = new Uint8Array(bytes);
  try { return new TextDecoder('utf-8', { fatal: true }).decode(u8).replace(/^﻿/, ''); }
  catch { return new TextDecoder('latin1').decode(u8); }
}
function setDirty(now) { if (now !== dirty) { dirty = now; send({ type: 'dirty', dirty: now }); } }

function make(markdown) {
  const el = document.getElementById('editor');
  const mode = (() => { try { return localStorage.getItem('konbimd.mode'); } catch { return null; } })();
  editor?.destroy();
  document.body.classList.toggle('dark', options.theme === 'dark');
  loading = true;
  editor = new Editor({
    el, height: '100%', initialValue: markdown, theme: options.theme, language: options.language,
    initialEditType: mode === 'markdown' ? 'markdown' : 'wysiwyg', previewStyle: window.innerWidth > 900 ? 'vertical' : 'tab',
    usageStatistics: false, hideModeSwitch: false, autofocus: false,
    toolbarItems: [['heading', 'bold', 'italic', 'strike'], ['hr', 'quote'], ['ul', 'ol', 'task', 'indent', 'outdent'], ['table', 'image', 'link'], ['code', 'codeblock']],
    linkAttributes: { target: '_blank', rel: 'noopener noreferrer' },
    events: {
      change: () => { if (!loading) setDirty(editor.getMarkdown() !== saved); },
      changeMode: (m) => { try { localStorage.setItem('konbimd.mode', m); } catch { /* sandbox */ } },
    },
  });
  // The editor may normalise the text on load: what it holds now is the saved state.
  saved = editor.getMarkdown(); loading = false; setDirty(false);
}

window.addEventListener('message', (e) => {
  if (e.source !== window.parent) return;
  const m = e.data;
  if (!m || m[KEY] !== 1 || !m.type) return;
  const reply = (body = {}, transfer) => send({ id: m.id, type: 'reply', ok: true, ...body }, transfer);
  try {
    if (m.type === 'init') {
      if (m.theme === 'dark' || m.theme === 'light') options.theme = m.theme;
      options.language = LANGS[String(m.locale || 'en').slice(0, 2)] || 'en-US';
      reply();
    } else if (m.type === 'load') { make(decode(m.bytes)); reply(); }
    else if (m.type === 'new') { make(''); reply(); }
    else if (m.type === 'export') {
      const text = m.format === 'html' ? editor.getHTML() : editor.getMarkdown();
      const bytes = new TextEncoder().encode(text.endsWith('\n') ? text : text + '\n').buffer;
      reply({ bytes }, [bytes]);
    } else if (m.type === 'markSaved') { saved = editor.getMarkdown(); setDirty(false); reply(); }
    else send({ id: m.id, type: 'reply', error: `unknown request ${m.type}` });
  } catch (err) { loading = false; send({ id: m.id, type: 'reply', error: String(err?.message || err) }); }
});
window.addEventListener('keydown', (e) => {
  if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 's') { e.preventDefault(); e.stopPropagation(); send({ type: 'saveRequest' }); }
}, true);
send({ type: 'ready', protocol: 1 });
