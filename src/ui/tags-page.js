// A tag's page (SPEC F42): what carries it, wherever it is in my Drive, with its folder.

import { ShellBar } from '../lib/shell-header.js';
import { createElement as h, useEffect, useState } from 'react';
import { EmptyState, Icon, List, ListRow, Loading, Page, RowAction, Text, Toolbar, ToolbarButton, ToolbarSpacer } from '@plugin-host/ui';
import { formatDate, formatSize } from '../lib/format.js';
import { parentPath } from '../lib/paths.js';
import { paneAction } from '../lib/preview.js';
import { projectsClient } from '../lib/projects.js';
import { editPath, openRoute, pagePath, viewPath } from '../lib/routes.js';
import { NewMenu } from './new-menu.js';

export function TagsView({ api, id, tags, narrow = false, lead = null, reloadKey = 0, onChanged }) {
  const t = api.i18n.t;
  const locale = api.i18n.getLocale?.();
  const tag = tags.tags.find((x) => x.id === id) || null;
  const [state, setState] = useState({ id: null, items: [], error: false });
  useEffect(() => {
    let live = true;
    (async () => {
      try {
        const service = await projectsClient(api);
        const answer = await service.tagItems(id);
        if (live) setState({ id, items: Array.isArray(answer?.items) ? answer.items : [], error: false });
      } catch {
        if (live) setState({ id, items: [], error: true });
      }
    })();
    return () => { live = false; };
  }, [api, id, reloadKey]);

  const fail = () => api.toast.error(t('labels.error.other'));
  const open = (r) => void openRoute(api, r.dir || !narrow ? pagePath(r.path) : (paneAction({ name: r.name }) === 'edit' ? editPath : viewPath)(r.path));
  const remove = async (r) => {
    try {
      const out = await (await projectsClient(api)).applyTags({ paths: [r.path], remove: [id] });
      if (out?.error) fail(); else onChanged?.();
    } catch { fail(); }
  };
  const edit = async () => {
    const result = await api.ui.openDialog({ title: t('labels.edit'), slot: 'plugin-dialog', width: 420, extraProps: { view: 'tag', id, name: tag.name, color: tag.color } });
    if (result?.changed) onChanged?.();
  };
  const drop = async () => {
    const ok = await api.ui.confirm({
      title: t('labels.deleteTitle', { name: tag.name }), message: t(tag.group ? 'labels.deleteTeam' : 'labels.deleteText', { count: tag.count }),
      confirmLabel: t('labels.delete'), cancelLabel: t('common.cancel'), danger: true,
    });
    if (!ok) return;
    try {
      const out = await (await projectsClient(api)).deleteTag(id);
      if (out?.error) { fail(); return; }
      onChanged?.();
      await openRoute(api, '');
    } catch { fail(); }
  };

  const toolbar = h(ShellBar, { on: narrow, title: tag?.name ?? t('labels.title'), lead: 'menu', onMenu: lead?.props.onClick, actions: tag ? { props: { items: [
      { icon: 'pencil', label: t('labels.edit'), onSelect: () => void edit() },
      { icon: 'trash', label: t('labels.delete'), danger: true, separated: true, onSelect: () => void drop() },
    ] } } : null, bar: Toolbar, barProps: null },
    lead,
    tag ? h('div', { style: { display: 'flex', alignItems: 'center', gap: 8, minWidth: 0 } }, h('span', { style: { display: 'flex', flex: 'none', color: tag.color } }, h(Icon, { name: 'tag', size: 'md' })), h(Text, { weight: 'medium', truncate: true }, tag.name), tag.group ? h(Text, { size: 'sm', tone: 'muted', truncate: true }, tag.group) : null) : null,
    h(ToolbarSpacer, null),
    tag ? h(NewMenu, {
      label: t('labels.actions'),
      trigger: (m) => h(ToolbarButton, { icon: 'dots', label: t('labels.actions'), compact: true, onClick: m.toggle }),
      items: [
        { id: 'edit', icon: 'pencil', label: t('labels.edit'), onSelect: () => void edit() },
        { id: 'delete', icon: 'trash', label: t('labels.delete'), danger: true, separated: true, onSelect: () => void drop() },
      ],
    }) : null);

  let body;
  if (state.id !== id) body = h(Loading, { label: t('browser.loading') });
  else if (state.error || !tag) body = h(EmptyState, { icon: 'tag', title: t('labels.gone') });
  else if (!state.items.length) body = h(EmptyState, { icon: 'tag', title: t('labels.empty'), description: t('labels.emptyHint') });
  else {
    body = h(List, { label: tag.name }, state.items.map((r) => {
      const parent = parentPath(r.path);
      const where = parent === '/' ? t('browser.home') : parent.slice(1);
      return h(ListRow, {
        key: r.path, title: r.name, icon: r.dir ? 'folder' : r.name, folder: r.dir, subtitle: where,
        meta: narrow || r.dir ? undefined : [formatSize(r.size, locale), formatDate(r.modified, locale)],
        onClick: () => open(r),
        actions: [
          h(RowAction, { key: 'folder', icon: 'folder-open', label: t('labels.show', { name: r.name }), onClick: () => void openRoute(api, pagePath(r.dir ? parent : r.path)) }),
          h(RowAction, { key: 'remove', icon: 'x', label: t('labels.remove', { name: r.name }), onClick: () => void remove(r) }),
        ],
      });
    }));
  }
  return h(Page, { flush: true }, toolbar, body);
}
