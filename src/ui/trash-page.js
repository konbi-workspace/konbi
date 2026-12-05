// Drive's trash (/~trash, SPEC F25): what was deleted, to restore or delete for good.

import { createElement as h, useEffect, useState } from 'react';
import { Button, EmptyState, List, ListRow, Loading, Page, RowAction, Text, Toolbar, ToolbarButton, ToolbarSpacer } from '@plugin-host/ui';
import { errorText } from '../lib/errors.js';
import { formatDate, formatSize } from '../lib/format.js';
import { baseName, parentPath } from '../lib/paths.js';
import { KEEP_DAYS, destroyItem, emptyTrash, listTrash, purgeTrash, restoreItem } from '../lib/trash.js';

export function TrashView({ api, client, connection, onChanged, lead = null }) {
  const t = api.i18n.t;
  const locale = api.i18n.getLocale?.();
  const [state, setState] = useState({ loading: true, items: [], error: null });
  const [reloadKey, setReloadKey] = useState(0);
  const [busy, setBusy] = useState(null);
  useEffect(() => {
    let live = true;
    setState((s) => ({ ...s, loading: true, error: null }));
    (async () => {
      await purgeTrash(client).catch(() => {});         // what has had its time; a failure waits
      return listTrash(client);
    })().then(
      (items) => { if (live) setState({ loading: false, items, error: null }); },
      (error) => { if (live) { connection.report(error); setState({ loading: false, items: [], error }); } },
    );
    return () => { live = false; };
  }, [client, reloadKey]);

  const run = async (key, fn) => {
    setBusy(key);
    try { await fn(); } catch (err) { connection.report(err); api.toast.error(errorText(t, err)); }
    finally { setBusy(null); setReloadKey((k) => k + 1); onChanged?.(); }
  };
  const folderName = (path) => (path === '/' ? t('browser.home') : path.slice(1));
  const restore = (item) => run(item.id, async () => {
    const to = await restoreItem(client, item);
    api.toast.success(t('trash.restored', { name: baseName(to), folder: folderName(parentPath(to)) }));
  });
  const forever = async (item) => {
    const ok = await api.ui.confirm({ title: t('trash.foreverTitle', { name: item.name }), message: t('trash.foreverText'), confirmLabel: t('trash.forever'), cancelLabel: t('common.cancel'), danger: true });
    if (ok) await run(item.id, () => destroyItem(client, item));
  };
  const empty = async () => {
    const ok = await api.ui.confirm({ title: t('trash.emptyTitle'), message: t('trash.foreverText'), confirmLabel: t('trash.emptyButton'), cancelLabel: t('common.cancel'), danger: true });
    if (ok) await run('empty', () => emptyTrash(client));
  };

  let body;
  if (state.loading && !state.items.length) body = h(Loading, { label: t('browser.loading') });
  else if (state.error) body = h(EmptyState, { icon: 'alert-triangle', title: errorText(t, state.error), actions: h(Button, { variant: 'secondary', size: 'sm', onClick: () => setReloadKey((k) => k + 1) }, t('common.retry')) });
  else if (!state.items.length) body = h(EmptyState, { icon: 'trash', title: t('trash.nothing'), description: t('trash.hint', { days: KEEP_DAYS }) });
  else {
    body = h(List, { label: t('trash.title') }, state.items.map((item) => h(ListRow, {
      key: item.id, title: item.name, icon: item.isDir ? 'folder' : item.name, folder: item.isDir,
      subtitle: [t('trash.from', { folder: folderName(parentPath(item.from)) }), t('trash.when', { date: formatDate(item.deleted, locale) }), item.isDir ? '' : formatSize(item.size, locale)].filter(Boolean).join(' · '),
      actions: [
        h(RowAction, { key: 'restore', icon: 'arrow-back-up', label: t('trash.restore'), onClick: () => { if (!busy) void restore(item); } }),
        h(RowAction, { key: 'forever', icon: 'trash', label: t('trash.forever'), danger: true, onClick: () => { if (!busy) void forever(item); } }),
      ],
    })));
  }
  return h(Page, { flush: true },
    h(Toolbar, null,
      lead,
      h(Text, { weight: 'medium' }, t('trash.title')),
      h(ToolbarSpacer, null),
      h(ToolbarButton, { icon: 'refresh', label: t('files.refresh'), compact: true, busy: state.loading, onClick: () => setReloadKey((k) => k + 1) }),
      h(ToolbarButton, { icon: 'trash', label: t('trash.emptyButton'), busy: busy === 'empty', disabled: !!busy || !state.items.length, onClick: () => void empty() })),
    state.items.length ? h('div', { style: { padding: '8px 16px' } }, h(Text, { size: 'xs', tone: 'muted' }, t('trash.hint', { days: KEEP_DAYS }))) : null,
    body);
}
