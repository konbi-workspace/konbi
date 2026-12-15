// An item's files and its earlier passwords, under its values in the reading pane.
import { createElement as h, useRef, useState } from 'react';
import { Button, DetailHeading, Row, Spinner, Text, ToolbarButton } from '@plugin-host/ui';
import { MAX_ATTACHMENT_BYTES } from '../lib/limits.js';
import { size } from './parts.js';

const box = { border: '1px solid var(--color-border)', borderRadius: 10, overflow: 'hidden' };
const line = { display: 'flex', alignItems: 'center', gap: 4, padding: '8px 8px 8px 12px', borderBottom: '1px solid color-mix(in srgb, var(--color-border) 60%, transparent)', marginBottom: -1 };

export function Files({ api, item, actions, editable }) {
  const t = api.i18n.t;
  const picker = useRef(null);
  const [busy, setBusy] = useState(null);       // 'add', or the id of the file at work
  const [removing, setRemoving] = useState(null);
  const files = item.attachments ?? [];
  if (!files.length && !editable) return null;

  const add = async (chosen) => {
    if (!chosen) return;
    if (chosen.size > MAX_ATTACHMENT_BYTES) { api.toast.error(t('files.large', { size: size(api, MAX_ATTACHMENT_BYTES) })); return; }
    setBusy('add');
    try { await actions.attach(item, { name: chosen.name, bytes: new Uint8Array(await chosen.arrayBuffer()) }); } finally { setBusy(null); }
  };
  const save = async (file) => {
    setBusy(file.id);
    try {
      const bytes = await actions.download(item, file);
      if (bytes) await api.ui.downloadFile({ content: bytes, filename: file.name, contentType: 'application/octet-stream' });
    } catch {
      api.toast.error(t('files.notSaved'));
    } finally { setBusy(null); }
  };

  return h('section', { 'data-testid': 'item-files' },
    files.length ? h(DetailHeading, null, t('files.title')) : null,
    files.length ? h('div', { style: box }, files.map((file) => h('div', { key: file.id, style: line },
      h('div', { style: { flex: 1, minWidth: 0 } },
        h('div', { style: { fontSize: 14, color: 'var(--color-foreground)', wordBreak: 'break-word' } }, file.unreadable ? t('files.unreadable') : file.name),
        h(Text, { tone: 'muted', size: 'xs' }, size(api, file.size))),
      removing === file.id
        ? [h(Button, { key: 'yes', size: 'sm', variant: 'destructive', onClick: async () => { setRemoving(null); setBusy(file.id); try { await actions.removeAttachment(item, file.id); } finally { setBusy(null); } } }, t('files.remove')),
          h(Button, { key: 'no', size: 'sm', variant: 'ghost', onClick: () => setRemoving(null) }, t('common.cancel'))]
        : [
          busy === file.id ? h(Spinner, { key: 'busy' }) : null,
          file.unreadable ? null : h(ToolbarButton, { key: 'save', icon: 'download', label: t('files.download', { name: file.name }), compact: true, disabled: !!busy, onClick: () => void save(file) }),
          editable ? h(ToolbarButton, { key: 'remove', icon: 'trash', label: t('files.removeNamed', { name: file.name }), compact: true, disabled: !!busy, onClick: () => setRemoving(file.id) }) : null,
        ]))) : null,
    editable ? h('div', { style: { marginTop: files.length ? 8 : 0 } },
      h('input', { ref: picker, type: 'file', 'data-testid': 'file-input', style: { display: 'none' }, onChange: (e) => { const [chosen] = e.target.files; e.target.value = ''; void add(chosen); } }),
      h(Row, null, h(Button, { size: 'sm', variant: 'secondary', icon: 'paperclip', busy: busy === 'add', disabled: !!busy, onClick: () => picker.current?.click() }, t('files.add')))) : null);
}

export function History({ api, item, Value, date }) {
  const t = api.i18n.t;
  const [open, setOpen] = useState(false);
  const earlier = item.history ?? [];
  if (!earlier.length) return null;
  return h('section', { 'data-testid': 'item-history' },
    h(Row, null, h(Button, { size: 'sm', variant: 'ghost', icon: open ? 'chevron-down' : 'chevron-right', onClick: () => setOpen((v) => !v) }, t('history.title', { count: earlier.length }))),
    open ? h('div', { style: { ...box, marginTop: 8 } }, earlier.map((entry, i) => h(Value, {
      key: `${i}:${entry.lastUsedDate}`, api, label: t('history.until', { date: date(api, entry.lastUsedDate) }), value: entry.password, secret: true,
    }))) : null);
}
