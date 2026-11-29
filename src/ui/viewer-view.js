// A file previewed in place inside Drive (/apps/drive/files/~view/<path>):
// text (editable, saved back to SFTPGo), pictures, PDFs (pdf-reader.js). Nothing goes
// through SFTPGo's own web pages.

import { createElement as h, useEffect, useRef, useState } from 'react';
import { Alert, Loading, Text, Toolbar, ToolbarButton, ToolbarSpacer } from '@plugin-host/ui';
import { SftpgoError, errorText } from '../lib/errors.js';
import { askToLeave, holdUnsaved } from '../lib/leave.js';
import { baseName } from '../lib/paths.js';
import { TEXT_EDIT_LIMIT, decodeText, imageType, looksBinary, previewKind, tooBig } from '../lib/preview.js';
import { openRoute, pagePath } from '../lib/routes.js';
import { usePdfReader } from './pdf-reader.js';

// `head(state, buttons)`: in the reading pane, whose bar shows the name and the way out
// and takes these; only a PDF's controls need a second bar.
export function ViewerView({ api, client, connection, path, size = 0, drawUrl, lead = null, onChanged, head = null }) {
  const t = api.i18n.t;
  const name = baseName(path);
  const kind = previewKind(name);
  const [state, setState] = useState({ status: 'loading' }); // loading | ready | error
  const [text, setText] = useState('');
  const [saved, setSaved] = useState('');
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState(null);
  const [url, setUrl] = useState(null);
  const bytesRef = useRef(null);
  const dirty = kind === 'text' && text !== saved;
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
        if (kind === 'text') {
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

  useEffect(() => holdUnsaved({ dirty: () => dirtyRef.current, ask: () => askToLeave(api, name) }), [path]);
  const close = () => openRoute(api, pagePath(path));

  const pdf = usePdfReader({ api, active: kind === 'pdf' && state.status === 'ready', bytesRef, name, drawUrl });
  const editable = kind === 'text' && state.status === 'ready' && !state.readOnly;
  const status = saving ? t('editor.saving') : dirty ? t('editor.unsaved') : state.readOnly ? t('view.readOnly') : '';
  const saveButton = editable
    ? h(ToolbarButton, { key: 'save', icon: 'device-floppy', label: t('editor.save'), compact: !!head, busy: saving, disabled: !dirty || saving, onClick: () => void save() })
    : null;
  let body;
  if (state.status === 'loading') body = h(Loading, { label: t('editor.loading') });
  else if (state.status === 'error') body = h('div', { style: { padding: 16 } }, h(Alert, { tone: 'error' },
    state.error instanceof SftpgoError ? errorText(t, state.error) : state.error.message || String(state.error)));
  else if (kind === 'image') body = h(ImageView, { url, name });
  else if (kind === 'pdf') body = pdf.body;
  else body = h(TextEditor, { value: text, onChange: setText, readOnly: !editable, label: name });

  return h('div', { style: { display: 'flex', flexDirection: 'column', height: '100%', minHeight: 0 } },
    head
      ? [h('div', { key: 'head', style: { flex: 'none' } }, head(status, saveButton)),
        pdf.controls ? h(Toolbar, { key: 'controls' }, h(ToolbarSpacer, null), pdf.controls) : null]
      : h(Toolbar, null,
        lead,
        h(ToolbarButton, { icon: 'arrow-left', label: t('editor.close'), compact: true, onClick: () => void close() }),
        h(Text, { weight: 'medium', truncate: true }, name),
        status ? h(Text, { tone: 'muted', size: 'sm' }, status) : null,
        h(ToolbarSpacer, null),
        pdf.controls,
        saveButton),
    pdf.bar,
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
