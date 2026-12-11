// Notifications (Chatto's feature record 012), in the conversation's place: what asks
// for one's attention, by day, filtered from the address.
import { createElement as h, useState } from 'react';
import { Button, EmptyState, Icon, List, ListRow, Loading, RowAction, Segmented, Select, ToolbarButton } from '@plugin-host/ui';
import { getApi } from '../lib/host.js';
import { TYPES, byDay, notificationRows, readIds, whenLabel } from '../lib/notify.js';
import { notificationsPath } from '../lib/route.js';
import { useReactive } from './hooks.js';
import { useWho } from './room.js';
import { Face, line } from './parts.js';
import { Day, Screen, Toolbar } from './screen.js';
import { tr } from '../lib/i18n.js';

const STATUS = [{ value: 'all', label: 'All' }, { value: 'unread', label: tr('Unread') }];

/** The writer's face with the reason on it. */
function Who({ person, cause }) {
  return h('span', { style: { position: 'relative', display: 'inline-flex', flex: 'none' } },
    h(Face, { person, size: 'md' }),
    h('span', { 'data-cause': cause.icon ?? 'reaction', style: { position: 'absolute', insetInlineEnd: -4, bottom: -4, width: 17, height: 17, borderRadius: 9, boxSizing: 'border-box', display: 'flex', alignItems: 'center', justifyContent: 'center',
      background: 'var(--color-background)', border: line, color: 'var(--color-primary)', fontSize: 10, lineHeight: 1 } },
    cause.emoji ?? h(Icon, { name: cause.icon, size: 'xs' })));
}

export function Notifications({ server, services, route, narrow, onMenu, show }) {
  const [busy, setBusy] = useState(null);                 // 'more' | 'dismiss'
  const who = useWho(server, services);
  const data = useReactive(() => {
    const store = server.notifications;
    return { all: store.occurrences, loaded: store.hasLoaded, loading: store.loading, error: store.error, more: store.hasMore };
  }, [server]);
  const filter = { status: route.status, type: route.type };
  const set = (change) => show(notificationsPath({ ...filter, ...change }));
  const store = server.notifications;
  const failed = (text) => () => getApi().toast.error(text);
  const more = () => { setBusy('more'); store.fetchPage(store.consumedCount).catch(failed(tr('More notifications couldn’t be read.'))).finally(() => setBusy(null)); };
  // Everything read, of every page and kind; what arrives unread meanwhile stays.
  const dismiss = async () => {
    setBusy('dismiss');
    try {
      await store.fetchAllPages();
      const ids = readIds(store.occurrences);
      if (ids.length) await store.deleteOccurrences(ids);
      else getApi().toast.info(tr('There is nothing read to dismiss.'));
    } catch { failed(tr('The read notifications couldn’t be dismissed.'))(); } finally { setBusy(null); }
  };
  const open = (row) => {
    if (!row.path) return;
    services.seen.expect(row.path.includes('/m/') ? row.eventId : null, row.unreadIds);
    show(row.path);
  };
  const rows = data ? notificationRows(data.all, filter) : [];
  const line1 = (row) => h('span', { style: { fontWeight: row.unread ? 600 : 400, color: row.unread ? 'var(--color-foreground)' : 'var(--color-muted-foreground)' } }, row.text);
  const draw = (row) => {
    const person = row.actor ? who(row.actor.id, row.actor) : { name: tr('Someone'), email: row.id };
    const place = row.direct ? tr('Direct message') : row.room?.name ? `#${row.room.name}` : '';
    const when = whenLabel(row.at);
    return h('div', { key: row.id, 'data-notification': row.unread ? 'unread' : 'read' }, h(ListRow, {
      icon: h(Who, { person, cause: row.cause }), title: line1(row),
      subtitle: narrow ? [place, when].filter(Boolean).join(' · ') : undefined,
      meta: narrow ? undefined : [place, when],
      onClick: row.path ? () => open(row) : undefined,
      actions: h(RowAction, { icon: 'x', label: tr('Delete notification'), onClick: () => store.deleteOccurrences(row.ids).catch(failed(tr('The notification couldn’t be deleted.'))) }),
    }));
  };
  const loadMore = data?.more ? h('div', { style: { display: 'flex', justifyContent: 'center', padding: 12 } }, h(Button, { variant: 'ghost', size: 'sm', busy: busy === 'more', disabled: !!busy, onClick: more }, tr('Load older'))) : null;

  let body;
  if (!data || (data.loading && !data.all.length)) body = h(Loading, { label: tr('Reading notifications') });
  else if (data.error && !data.all.length) body = h(EmptyState, { icon: 'alert-triangle', title: tr('Notifications couldn’t be read'), actions: h(Button, { icon: 'refresh', onClick: () => store.fetch() }, tr('Retry')) });
  else if (!rows.length) {
    body = [h(EmptyState, { key: 'none', icon: 'bell', title: route.status === 'unread' ? tr('Nothing unread') : route.type === 'all' ? tr('No notifications') : tr('No notifications of this kind'),
      description: data.more ? tr('There may be some among the older ones.') : undefined }), loadMore];
  } else {
    body = [byDay(rows, (r) => r.at).map((day) => h('section', { key: day.label, 'aria-label': day.label }, h(Day, null, day.label), h(List, { label: day.label }, day.items.map(draw)))), loadMore];
  }

  return h(Screen, { title: tr('Notifications'), narrow, onMenu,
    actions: [
      h(ToolbarButton, { key: 'dismiss', icon: 'checks', label: tr('Dismiss read'), compact: narrow, busy: busy === 'dismiss', disabled: !!busy || !data?.all.length, onClick: dismiss }),
      h(ToolbarButton, { key: 'rules', icon: 'settings', label: tr('Notification rules'), compact: true, onClick: () => show('notifications/settings') }),
    ],
    toolbar: h(Toolbar, null,
      h(Segmented, { label: tr('Which notifications'), value: route.status, options: STATUS, onChange: (status) => set({ status }) }),
      h(Select, { 'aria-label': tr('Kind'), value: route.type, options: TYPES, onChange: (type) => set({ type }) })),
  }, body);
}
