// A file previewed in place inside Drive (/apps/drive/files/~view/<path>):
// text and Markdown (editable, saved back to SFTPGo), pictures, PDFs (konbi PDF
// viewer, pdf.js, in a frame). Nothing goes through SFTPGo's own web pages.

import { createElement as h, useEffect, useMemo, useRef, useState } from 'react';
import { Alert, Loading, Segmented, Text, Toolbar, ToolbarButton, ToolbarSpacer } from '@plugin-host/ui';
import { markdownElements } from '../lib/markdown.js';
import { SftpgoError, errorText } from '../lib/errors.js';
import { baseName } from '../lib/paths.js';
import { TEXT_EDIT_LIMIT, decodeText, imageType, looksBinary, previewKind, tooBig } from '../lib/preview.js';
import { DEFAULT_DRAW_URL, editorOrigin } from '../lib/documents.js';
import { openRoute, pagePath } from '../lib/routes.js';

const mdStyles = `
.konbi-md { max-width: 860px; margin: 0 auto; padding: 24px 28px 48px; line-height: 1.6; font-size: 15px; color: var(--color-foreground); overflow-wrap: anywhere; }
.konbi-md h1, .konbi-md h2 { border-bottom: 1px solid var(--color-border); padding-bottom: .3em; }
.konbi-md h1 { font-size: 1.8em; } .konbi-md h2 { font-size: 1.4em; } .konbi-md h3 { font-size: 1.15em; }
.konbi-md a { color: var(--color-primary); }
.konbi-md code { font-family: ui-monospace, SFMono-Regular, Menlo, monospace; font-size: .9em; background: var(--color-muted); padding: .15em .35em; border-radius: 4px; }
.konbi-md pre { background: var(--color-muted); padding: 12px 14px; border-radius: 6px; overflow-x: auto; }
.konbi-md pre code { background: none; padding: 0; }
.konbi-md blockquote { margin: 0; padding: 0 1em; color: var(--color-muted-foreground); border-inline-start: 3px solid var(--color-border); }
.konbi-md table { border-collapse: collapse; display: block; overflow-x: auto; }
.konbi-md th, .konbi-md td { border: 1px solid var(--color-border); padding: 6px 12px; }
.konbi-md img { max-width: 100%; }
.konbi-md hr { border: 0; border-top: 1px solid var(--color-border); }
`;

export function ViewerView({ api, client, connection, path, size = 0, drawUrl, lead = null, onChanged }) {
  const t = api.i18n.t;
  const name = baseName(path);
  const kind = previewKind(name);
  const [state, setState] = useState({ status: 'loading' }); // loading | ready | error
  const [text, setText] = useState('');
  const [saved, setSaved] = useState('');
  const [mode, setMode] = useState(kind === 'markdown' ? 'preview' : 'edit');
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState(null);
  const [url, setUrl] = useState(null);
  const bytesRef = useRef(null);
  const dirty = (kind === 'text' || kind === 'markdown') && text !== saved;
  const dirtyRef = useRef(false);
  dirtyRef.current = dirty;

  useEffect(() => {
    let live = true, objectUrl = null;
    setState({ status: 'loading' }); setError(null); setUrl(null);
    (async () => {
      try {
        if (tooBig(kind, size)) throw Object.assign(new Error(t('view.tooBig')), { tooBig: true });
        const bytes = await client.download({ path, name, size });
        if (!live) return;
        if (kind === 'text' || kind === 'markdown') {
          if (looksBinary(bytes)) throw new Error(t('view.binary'));
          const s = decodeText(bytes);
          setText(s); setSaved(s);
          setState({ status: 'ready', readOnly: bytes.byteLength > TEXT_EDIT_LIMIT });
        } else if (kind === 'image') {
          objectUrl = URL.createObjectURL(new Blob([bytes], { type: imageType(name) }));
          setUrl(objectUrl); setState({ status: 'ready' });
        } else if (kind === 'pdf') {
          bytesRef.current = bytes; setState({ status: 'ready' });
        } else {
          throw new Error(t('view.unsupported'));
        }
      } catch (err) {
        if (live) setState({ status: 'error', error: err });
      }
    })();
    return () => { live = false; if (objectUrl) URL.revokeObjectURL(objectUrl); };
  }, [path]);

  const save = async () => {
    setSaving(true);
    try {
      const body = new TextEncoder().encode(text);
      await client.upload(path, body);
      setSaved(text); setError(null);
      api.toast.success(t('view.saved', { name }));
      onChanged?.();
    } catch (err) { connection.report?.(err); setError(err); }
    finally { setSaving(false); }
  };
  const saveRef = useRef(save); saveRef.current = save;
  useEffect(() => {
    const onKey = (e) => {
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 's' && dirtyRef.current) { e.preventDefault(); void saveRef.current(); }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, []);

  const close = async () => {
    if (dirtyRef.current) {
      const ok = await api.ui.confirm({ title: t('editor.leaveTitle', { name }), message: t('editor.leaveText'), confirmLabel: t('editor.leave'), cancelLabel: t('common.cancel'), danger: true });
      if (!ok) return;
    }
    await openRoute(api, pagePath(path));
  };

  const editable = (kind === 'text' || kind === 'markdown') && state.status === 'ready' && !state.readOnly;
  const status = saving ? t('editor.saving') : dirty ? t('editor.unsaved') : state.readOnly ? t('view.readOnly') : '';
  let body;
  if (state.status === 'loading') body = h(Loading, { label: t('editor.loading') });
  else if (state.status === 'error') body = h('div', { style: { padding: 16 } }, h(Alert, { tone: 'error' },
    state.error instanceof SftpgoError ? errorText(t, state.error) : state.error.message || String(state.error)));
  else if (kind === 'image') body = h(ImageView, { url, name });
  else if (kind === 'pdf') body = h(PdfFrame, { api, bytesRef, name, drawUrl });
  else if (kind === 'markdown' && mode === 'preview') body = h(MarkdownView, { text });
  else body = h(TextEditor, { value: text, onChange: setText, readOnly: !editable, label: name });

  return h('div', { style: { display: 'flex', flexDirection: 'column', height: '100%', minHeight: 0 } },
    h(Toolbar, null,
      lead,
      h(ToolbarButton, { icon: 'arrow-left', label: t('editor.close'), compact: true, onClick: () => void close() }),
      h(Text, { weight: 'medium', truncate: true }, name),
      status ? h(Text, { tone: 'muted', size: 'sm' }, status) : null,
      h(ToolbarSpacer, null),
      kind === 'markdown' && state.status === 'ready'
        ? h(Segmented, { value: mode, onChange: setMode, label: t('view.mode'),
            options: [{ value: 'preview', label: t('view.preview') }, { value: 'edit', label: t(editable ? 'view.edit' : 'view.source') }] })
        : null,
      editable && (kind === 'text' || mode === 'edit')
        ? h(ToolbarButton, { icon: 'device-floppy', label: t('editor.save'), busy: saving, disabled: !dirty || saving, onClick: () => void save() })
        : null),
    error ? h(Alert, { tone: 'error' }, error instanceof SftpgoError ? errorText(t, error) : t('editor.error', { message: error.message || String(error) })) : null,
    h('div', { style: { flex: 1, minHeight: 0, overflow: 'auto', display: 'flex', flexDirection: 'column' } }, body));
}

function TextEditor({ value, onChange, readOnly, label }) {
  return h('textarea', {
    value, readOnly, spellCheck: false, 'aria-label': label, 'data-testid': 'drive-text-editor',
    onChange: (e) => onChange(e.target.value),
    style: { flex: 1, width: '100%', boxSizing: 'border-box', border: 0, outline: 'none', resize: 'none', padding: '14px 18px',
      font: '13px/1.55 ui-monospace, SFMono-Regular, Menlo, Consolas, monospace', tabSize: 4,
      background: 'var(--color-background)', color: 'var(--color-foreground)' },
  });
}

function MarkdownView({ text }) {
  const content = useMemo(() => markdownElements(text), [text]);
  return h('div', null,
    h('style', null, mdStyles),
    h('div', { className: 'konbi-md', 'data-testid': 'drive-markdown' }, content));
}

function ImageView({ url, name }) {
  const [fit, setFit] = useState(true);
  return h('div', {
    style: { flex: 1, display: 'flex', alignItems: fit ? 'center' : 'flex-start', justifyContent: fit ? 'center' : 'flex-start',
      padding: 16, minHeight: 0, background: 'repeating-conic-gradient(var(--color-muted) 0% 25%, transparent 0% 50%) 50% / 20px 20px' },
  }, url ? h('img', {
    src: url, alt: name, 'data-testid': 'drive-image', onClick: () => setFit(!fit),
    style: fit ? { maxWidth: '100%', maxHeight: '100%', objectFit: 'contain', cursor: 'zoom-in' } : { cursor: 'zoom-out' },
  }) : null);
}

function PdfFrame({ api, bytesRef, name, drawUrl }) {
  const t = api.i18n.t;
  const frameRef = useRef(null);
  const origin = editorOrigin(drawUrl, DEFAULT_DRAW_URL);
  const [failed, setFailed] = useState(null);
  useEffect(() => {
    const onMessage = (e) => {
      if (!e.source || e.source !== frameRef.current?.contentWindow) return;
      const m = e.data;
      if (!m || m.konbipdf !== 1) return;
      if (m.type === 'ready' && bytesRef.current) {
        const b = bytesRef.current;
        const buf = b.buffer.slice(b.byteOffset, b.byteOffset + b.byteLength);
        frameRef.current.contentWindow.postMessage({ konbipdf: 1, id: 1, type: 'load', bytes: buf,
          dark: document.documentElement.classList.contains('dark') }, '*', [buf]);
      } else if (m.type === 'reply' && !m.ok) {
        setFailed(m.password ? t('view.pdfPassword') : t('view.pdfFailed'));
      }
    };
    window.addEventListener('message', onMessage);
    return () => window.removeEventListener('message', onMessage);
  }, []);
  return h('div', { style: { flex: 1, display: 'flex', flexDirection: 'column', minHeight: 0 } },
    failed ? h(Alert, { tone: 'warning' }, failed) : null,
    h('iframe', { ref: frameRef, src: `${origin}/pdf.html`, title: t('view.pdfTitle', { name }), 'data-testid': 'drive-pdf',
      style: { flex: 1, width: '100%', border: 0, minHeight: 0 } }));
}
