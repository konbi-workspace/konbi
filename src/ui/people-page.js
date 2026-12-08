// Folders shared with people and groups (/~people, SPEC F34): the ones I share, with who has them
// and how; the ones shared with me, with my right. Opening one manages it (people-dialog.js).

import { createElement as h, useCallback, useEffect, useState } from 'react';
import { Badge, Button, EmptyState, Icon, List, ListRow, Loading, Page, RowAction, Text, Toolbar, ToolbarButton, ToolbarSpacer } from '@plugin-host/ui';
import { errorText } from '../lib/errors.js';
import { openRoute, pagePath } from '../lib/routes.js';
import { projectsClient } from '../lib/projects.js';

const names = (members, t) => {
  const first = members.slice(0, 3).map((m) => m.name).join(', ');
  return members.length > 3 ? t('people.andMore', { names: first, count: members.length - 3 }) : first;
};

export function PeopleView({ api, connection, lead = null, onChanged, reloadKey = 0 }) {
  const t = api.i18n.t;
  const [state, setState] = useState({ loading: true, data: null, shared: [], error: null });
  const [again, setAgain] = useState(0);
  useEffect(() => {
    let live = true;
    setState((s) => ({ ...s, loading: true, error: null }));
    (async () => {
      try {
        const service = await projectsClient(api);
        if (!service) throw new Error('no service');
        const [data, shared] = await Promise.all([service.shares(), service.shared()]);
        if (live) setState({ loading: false, data, shared: Array.isArray(shared) ? shared : [], error: null });
      } catch (error) {
        if (live) { connection.report?.(error); setState({ loading: false, data: null, shared: [], error }); }
      }
    })();
    return () => { live = false; };
  }, [api, again, reloadKey]);
  const refresh = useCallback(() => { setAgain((n) => n + 1); onChanged?.(); }, [onChanged]);

  const manage = async (path, name, id) => {
    const result = await api.ui.openDialog({ title: t('people.title', { name }), slot: 'plugin-dialog', width: 560, extraProps: { view: 'people', path, name, id } });
    if (result?.changed) refresh();
  };
  const stop = async (s) => {
    const ok = await api.ui.confirm({ title: t('people.stopTitle', { name: s.name }), message: t('people.stopText'), confirmLabel: t('people.stop'), cancelLabel: t('common.cancel'), danger: true });
    if (!ok) return;
    try {
      const service = await projectsClient(api);
      const out = await service.unshare(s.id);
      if (out?.error) throw new Error(out.error);
      api.toast.success(t('people.stopped')); refresh();
    } catch (err) { api.toast.error(errorText(t, err)); }
  };
  const leave = async (s) => {
    const ok = await api.ui.confirm({ title: t('people.leaveTitle', { name: s.name }), message: t('people.leaveText', { owner: s.ownerName }), confirmLabel: t('people.leave'), cancelLabel: t('common.cancel'), danger: true });
    if (!ok) return;
    try {
      const service = await projectsClient(api);
      const out = await service.unshare(s.id, `user:${connection.conn?.username}`);
      if (out?.error) throw new Error(out.error);
      api.toast.success(t('people.left')); refresh();
    } catch (err) { api.toast.error(errorText(t, err)); }
  };

  const { data } = state;
  const heading = (text) => h('div', { style: { padding: '14px 16px 4px', fontWeight: 600, fontSize: 14 } }, text);
  let body;
  if (state.loading) body = h(Loading, { label: t('browser.loading') });
  else if (state.error) body = h(EmptyState, { icon: 'alert-triangle', title: t('people.error.load'), actions: h(Button, { variant: 'secondary', size: 'sm', onClick: refresh }, t('common.retry')) });
  else if (!data.owned.length && !data.received.length) body = h(EmptyState, { icon: 'users', title: t('people.empty'), description: t('people.emptyHint') });
  else {
    const place = (id) => state.shared.find((f) => f.id === id)?.path;
    body = h('div', null,
      data.owned.length ? heading(t('people.byMe')) : null,
      data.owned.length ? h(List, { label: t('people.byMe') }, data.owned.map((s) => h(ListRow, {
        key: s.id, title: s.path.slice(1), icon: h(Icon, { name: 'folder' }), onClick: () => void manage(s.path, s.name),
        subtitle: s.lost ? t('people.lostShort') : names(s.members, t),
        meta: s.lost ? [h(Badge, { key: 'lost', tone: 'warning' }, t('people.lostBadge'))] : undefined,
        actions: [
          h(RowAction, { key: 'manage', icon: 'users', label: t('people.manage'), onClick: () => void manage(s.path, s.name) }),
          h(RowAction, { key: 'stop', icon: 'trash', label: t('people.stop'), danger: true, onClick: () => void stop(s) }),
        ],
      }))) : null,
      data.received.length ? heading(t('people.withMe')) : null,
      data.received.length ? h(List, { label: t('people.withMe') }, data.received.map((s) => h(ListRow, {
        key: s.id, title: s.name, icon: h(Icon, { name: 'folder' }), disabled: s.lost,
        subtitle: [t('people.from', { owner: s.ownerName }), t(`people.right.${s.right}`), s.lost ? t('people.lostBadge') : null].filter(Boolean).join(' · '),
        onClick: place(s.id) ? () => void openRoute(api, pagePath(place(s.id))) : undefined,
        actions: [
          s.share ? h(RowAction, { key: 'manage', icon: 'users', label: t('people.manage'), onClick: () => void manage(place(s.id) || '/', s.name, s.id) }) : null,
          s.direct ? h(RowAction, { key: 'leave', icon: 'logout', label: t('people.leave'), danger: true, onClick: () => void leave(s) }) : null,
        ],
      }))) : null);
  }
  return h(Page, { flush: true },
    h(Toolbar, null,
      lead,
      h(Text, { weight: 'medium' }, t('app.people')),
      h(ToolbarSpacer, null),
      h(ToolbarButton, { icon: 'refresh', label: t('files.refresh'), compact: true, busy: state.loading, onClick: () => setAgain((n) => n + 1) })),
    body);
}
