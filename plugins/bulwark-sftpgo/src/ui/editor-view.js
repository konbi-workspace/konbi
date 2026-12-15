// A document open in EdenText, a whiteboard in konbi draw (Excalidraw), a Markdown file
// in the konbi Markdown editor (Toast UI) or a spreadsheet in konbi sheet, inside Drive
// (/apps/drive/files/~edit/<path>).
// The file stays in SFTPGo: loaded from there, saved back there (Save or Ctrl+S).

import { ShellBar } from '../lib/shell-header.js';
import { createElement as h, useEffect, useRef, useState } from 'react';
import { Alert, Text, Toolbar, ToolbarButton, ToolbarSpacer } from '@plugin-host/ui';
import { UPLOAD_LIMIT } from '../lib/client.js';
import { SftpgoError, errorText } from '../lib/errors.js';
import { askToLeave, holdUnsaved } from '../lib/leave.js';
import { baseName, parentPath } from '../lib/paths.js';
import { createEditorChannel, downloadAs, editorFor } from '../lib/documents.js';
import { openRoute, pagePath } from '../lib/routes.js';
import { planUpload } from '../lib/save.js';

/** The webmail's colours, for an editor that takes them (the spreadsheet). */
function themeColours() {
  const style = getComputedStyle(document.documentElement);
  const of = (name) => style.getPropertyValue(name).trim() || undefined;
  return { primary: of('--color-primary'), muted: of('--color-muted'), foreground: of('--color-foreground'), border: of('--color-border') };
}

// `head(state, buttons)`: in the reading pane, whose bar shows the name and the way out
// and takes these; `extra` and `onBack`: the full view's.
export function EditorView({ api, client, connection, path, entry = null, editorUrl, drawUrl, lead = null, onChanged, head = null, extra = null, onBack }) {
  const t = api.i18n.t;
  const name = baseName(path);
  const editor = editorFor(name, { editorUrl, drawUrl });
  const origin = editor.origin;
  const frameRef = useRef(null);
  const channel = useRef(null);
  const [status, setStatus] = useState('loading'); // loading | ready | saving | error
  const [dirty, setDirty] = useState(false);
  const [error, setError] = useState(null);
  const dirtyRef = useRef(false);
  dirtyRef.current = dirty;

  const save = async () => {
    const ch = channel.current;
    if (!ch) return;
    setStatus('saving');
    try {
      const out = await ch.request({ type: 'export', format: editor.save });
      await client.upload(path, out.bytes);
      await ch.request({ type: 'markSaved' });
      setError(null);
      onChanged?.();
    } catch (err) {
      connection.report?.(err);
      setError(err);
    } finally {
      setStatus('ready');
    }
  };
  const saveRef = useRef(save);
  saveRef.current = save;

  useEffect(() => {
    let live = true;
    setStatus('loading'); setDirty(false); setError(null);
    // The editor frame inherits Bulwark's sandbox, so its origin is opaque ("null"):
    // messages go to '*' and are told apart by window (only our own frame), not origin.
    const post = (msg, transfer) => frameRef.current?.contentWindow?.postMessage(msg, '*', transfer || []);
    const ch = createEditorChannel(post, async (ev) => {
      if (ev.type === 'dirty') setDirty(!!ev.dirty);
      else if (ev.type === 'saveRequest') void saveRef.current();
      else if (ev.type === 'download' && editor.kind === 'sheet') {
        const file = downloadAs(ev.name);
        if (file && ev.bytes) void api.ui.downloadFile({ content: new Uint8Array(ev.bytes), ...file });
      }
      else if (ev.type === 'refused') { setError(new Error(t('editor.refused'))); setStatus('error'); }
      else if (ev.type === 'ready') {
        try {
          await ch.request({ type: 'init', theme: document.documentElement.classList.contains('dark') ? 'dark' : undefined, locale: api.i18n.getLocale?.(), user: connection.conn?.username ? { name: connection.conn.username } : undefined, name,
            ai: false, dictation: false,                          // documents and voices stay here
            ...(editor.kind === 'sheet' ? { colors: themeColours() } : {}) });
          let bytes = null;
          try { bytes = await client.download({ path, name, size: entry?.size ?? 0 }, { limit: UPLOAD_LIMIT }); } catch (err) {
            if (!(err instanceof SftpgoError && err.code === 'not_found')) throw err;
          }
          if (!live) return;
          if (bytes) {
            const buf = bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength);
            await ch.request({ type: 'load', bytes: buf, name }, [buf]);
            setStatus('ready');
          } else {
            // A new document: create the file right away, so it's in the folder.
            await ch.request({ type: 'new', name });
            setStatus('ready');
            await saveRef.current();
          }
        } catch (err) {
          if (live) { setError(err); setStatus('error'); }
        }
      }
    }, editor.key);
    channel.current = ch;
    const onMessage = (e) => { if (e.source && e.source === frameRef.current?.contentWindow) ch.receive(e.data); };
    window.addEventListener('message', onMessage);
    return () => { live = false; window.removeEventListener('message', onMessage); ch.close(); channel.current = null; };
  }, [path, origin]);

  useEffect(() => holdUnsaved({ dirty: () => dirtyRef.current, ask: () => askToLeave(api, name) }), [path]);
  const close = onBack ?? (() => openRoute(api, pagePath(path)));
  // Exports: a PDF of a document is downloaded; whiteboard pictures are saved
  // next to the drawing in Drive.
  const exportAs = async (format) => {
    try {
      const out = await channel.current.request({ type: 'export', format });
      const file = name.replace(/\.[^.]+$/, '') + '.' + format;
      if (format === 'pdf') {
        await api.ui.downloadFile({ content: new Uint8Array(out.bytes), filename: file, contentType: 'application/pdf' });
        return;
      }
      const dest = await planUpload(client, parentPath(path), file);
      await client.upload(dest, out.bytes);
      api.toast.success(t('draw.exported', { name: baseName(dest) }));
      onChanged?.();
    } catch (err) { setError(err); }
  };

  const state = status === 'saving' ? t('editor.saving') : status === 'loading' ? t('editor.loading') : dirty ? t('editor.unsaved') : status === 'ready' ? t('editor.saved') : '';
  const buttons = [
    ...editor.exports.map((f) => h(ToolbarButton, { key: f, icon: `file-type-${f}`, label: t(f === 'pdf' ? 'editor.pdf' : `draw.export.${f}`), compact: !!head || f === 'pdf', disabled: status !== 'ready', onClick: () => void exportAs(f) })),
    h(ToolbarButton, { key: 'save', icon: 'device-floppy', label: t('editor.save'), compact: !!head, busy: status === 'saving', disabled: status !== 'ready', onClick: () => void save() }),
  ];
  return h('div', { style: { display: 'flex', flexDirection: 'column', height: '100%' } },
    head ? head(state, buttons) : h(ShellBar, { title: baseName(path), note: state, lead: 'back', onBack: close, actions: buttons, bar: Toolbar, barProps: null },
      lead,
      h(ToolbarButton, { icon: 'arrow-left', label: t('editor.close'), compact: true, onClick: () => void close() }),
      h('div', { style: { flex: '0 1 auto', minWidth: 40, overflow: 'hidden', whiteSpace: 'nowrap' } }, h(Text, { weight: 'medium', truncate: true }, name)),
      h(Text, { tone: 'muted', size: 'sm' }, state),
      h(ToolbarSpacer, null),
      buttons,
      extra),
    error ? h(Alert, { tone: 'error' }, error instanceof SftpgoError ? errorText(t, error) : t('editor.error', { message: error.message || String(error) })) : null,
    h('iframe', {
      ref: frameRef, key: path, src: `${origin}${editor.page}`, title: t('editor.frameTitle', { name }),
      style: { flex: 1, width: '100%', border: 0, minHeight: 0 },
    }));
}
