// The backups there are, and looking inside one to download a file.
import { createElement as h, useEffect, useState } from 'react';
import { Alert, Breadcrumbs, Card, EmptyState, Icon, ListRow, Loading, ToolbarButton } from '@plugin-host/ui';
import { bytes, dateTime } from '../lib/format.js';

const ROOT = '/';
// The first folders of a backup, as the service names them.
const PARTS = ['mail', 'contacts', 'calendars', 'drive', 'photos', 'library', 'files', 'ram', 'stalwart'];
const LIMIT = 25 * 1024 * 1024;

function Browser({ api, client, snapshot, onClose }) {
  const t = api.i18n.t;
  const locale = api.i18n.locale || undefined;
  const [path, setPath] = useState(ROOT);
  const [found, setFound] = useState(null);
  const [error, setError] = useState(null);
  useEffect(() => {
    let current = true;
    setFound(null);
    setError(null);
    client.files(snapshot.id, path).then((f) => { if (current) setFound(f); }).catch(() => { if (current) setError(t('app.unreachable')); });
    return () => { current = false; };
  }, [client, snapshot.id, path]);

  const download = async (file) => {
    setError(null);
    try {
      const content = await client.file(snapshot.id, file.path);
      await api.ui.downloadFile({ content, filename: file.name, contentType: 'application/octet-stream' });
    } catch { setError(t('files.failed')); }
  };

  const named = (name, depth) => (depth === 0 && PARTS.includes(name) ? t(`part.${name}`) : name);
  const parts = path.split('/').filter(Boolean);
  const crumbs = [{ id: ROOT, label: t('files.root') }, ...parts.map((p, i) => ({ id: `/${parts.slice(0, i + 1).join('/')}`, label: named(p, i) }))];
  return h(Card, { title: t('files.title', { date: dateTime(snapshot.time, locale) }), padded: false, actions: h(ToolbarButton, { icon: 'x', label: t('common.close'), compact: true, onClick: onClose }) },
    h('div', { style: { padding: '8px 12px', display: 'flex' } }, h(Breadcrumbs, { items: crumbs, onSelect: setPath, label: t('files.path') })),
    error ? h('div', { style: { padding: '0 12px 8px' } }, h(Alert, { tone: 'danger' }, error)) : null,
    !found ? (error ? null : h(Loading, { label: t('app.loading') }))
      : found.files.length
        ? h('div', { role: 'list', style: { maxHeight: 360, overflowY: 'auto' } }, found.files.map((f) => h(ListRow, {
          key: f.path, title: named(f.name, parts.length), folder: f.dir, icon: f.dir ? undefined : h(Icon, { name: 'file-text' }),
          subtitle: f.dir ? undefined : bytes(f.size, locale), onClick: f.dir ? () => setPath(f.path) : undefined,
          actions: !f.dir && f.size <= LIMIT ? h(ToolbarButton, { icon: 'download', label: t('files.download'), compact: true, onClick: () => void download(f) }) : null,
        })))
        : h(EmptyState, { icon: 'folder', title: t('files.empty'), compact: true }),
    h('div', { style: { padding: '8px 12px', fontSize: 12, color: 'var(--color-muted-foreground)' } }, t('files.hint')));
}

export function History({ api, client, snapshots }) {
  const t = api.i18n.t;
  const locale = api.i18n.locale || undefined;
  const [open, setOpen] = useState(null);
  return h('div', { style: { display: 'flex', flexDirection: 'column', gap: 24 } },
    open ? h(Browser, { key: open.id, api, client, snapshot: open, onClose: () => setOpen(null) }) : null,
    h(Card, { title: t('history.title'), padded: false },
      snapshots.length
        ? h('div', { role: 'list' }, snapshots.map((s) => h(ListRow, {
          key: s.id, title: dateTime(s.time, locale), subtitle: bytes(s.size, locale), icon: h(Icon, { name: 'archive' }), onClick: () => setOpen(s),
        })))
        : h(EmptyState, { icon: 'archive', title: t('history.empty'), compact: true })));
}
