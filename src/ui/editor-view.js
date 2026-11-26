// A document open in EdenText, inside the SFTPGo app (/apps/sftpgo/files/~edit/<path>).
// The file stays in SFTPGo: loaded from there, saved back there (Save or Ctrl+S).

import { createElement as h, useEffect, useRef, useState } from 'react';
import { Alert, Text, Toolbar, ToolbarButton, ToolbarSpacer } from '@plugin-host/ui';
import { SftpgoError, errorText } from '../lib/errors.js';
import { baseName, parentPath } from '../lib/paths.js';
import { createEditorChannel, editorOrigin, saveFormat } from '../lib/documents.js';
import { openRoute, pagePath } from '../lib/routes.js';

export function EditorView({ api, client, connection, path, editorUrl, lead = null, onChanged }) {
  const t = api.i18n.t;
  const name = baseName(path);
  const origin = editorOrigin(editorUrl);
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
      const out = await ch.request({ type: 'export', format: saveFormat(name) });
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
      else if (ev.type === 'refused') { setError(new Error(t('editor.refused'))); setStatus('error'); }
      else if (ev.type === 'ready') {
        try {
          await ch.request({ type: 'init', locale: api.i18n.getLocale?.(), user: connection.conn?.username ? { name: connection.conn.username } : undefined, name, ai: false });
          let bytes = null;
          try { bytes = await client.download({ path, name, size: 0 }); } catch (err) {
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
    });
    channel.current = ch;
    const onMessage = (e) => { if (e.source && e.source === frameRef.current?.contentWindow) ch.receive(e.data); };
    window.addEventListener('message', onMessage);
    return () => { live = false; window.removeEventListener('message', onMessage); ch.close(); channel.current = null; };
  }, [path, origin]);

  const close = async () => {
    if (dirtyRef.current) {
      const ok = await api.ui.confirm({ title: t('editor.leaveTitle', { name }), message: t('editor.leaveText'), confirmLabel: t('editor.leave'), cancelLabel: t('common.cancel'), danger: true });
      if (!ok) return;
    }
    await openRoute(api, pagePath(path));
  };
  const pdf = async () => {
    try {
      const out = await channel.current.request({ type: 'export', format: 'pdf' });
      await api.ui.downloadFile({ content: new Uint8Array(out.bytes), filename: name.replace(/\.[^.]+$/, '') + '.pdf', contentType: 'application/pdf' });
    } catch (err) { setError(err); }
  };

  const state = status === 'saving' ? t('editor.saving') : status === 'loading' ? t('editor.loading') : dirty ? t('editor.unsaved') : status === 'ready' ? t('editor.saved') : '';
  return h('div', { style: { display: 'flex', flexDirection: 'column', height: '100%' } },
    h(Toolbar, null,
      lead,
      h(ToolbarButton, { icon: 'arrow-left', label: t('editor.close'), compact: true, onClick: () => void close() }),
      h(Text, { weight: 'medium', truncate: true }, name),
      h(Text, { tone: 'muted', size: 'sm' }, state),
      h(ToolbarSpacer, null),
      h(ToolbarButton, { icon: 'file-type-pdf', label: t('editor.pdf'), compact: true, disabled: status !== 'ready', onClick: () => void pdf() }),
      h(ToolbarButton, { icon: 'device-floppy', label: t('editor.save'), busy: status === 'saving', disabled: status !== 'ready', onClick: () => void save() })),
    error ? h(Alert, { tone: 'error' }, error instanceof SftpgoError ? errorText(t, error) : t('editor.error', { message: error.message || String(error) })) : null,
    h('iframe', {
      ref: frameRef, key: path, src: `${origin}/?embed=1`, title: t('editor.frameTitle', { name }),
      style: { flex: 1, width: '100%', border: 0, minHeight: 0 },
    }));
}
