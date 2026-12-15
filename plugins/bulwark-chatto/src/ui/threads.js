// "My threads" (Chatto's feature record 044), in the conversation's place: the threads
// one follows, with what is new in them.
import { createElement as h, useCallback, useEffect, useRef, useState } from 'react';
import { Button, EmptyState, List, ListRow, Loading, RowAction, SearchInput, Segmented, Select, Tabs } from '@plugin-host/ui';
import { getApi } from '../lib/host.js';
import { byDay, whenLabel } from '../lib/notify.js';
import { threadsPath } from '../lib/route.js';
import { changesThreads, threadQuery, threadRow } from '../lib/threads.js';
import { useWho } from './room.js';
import { Face, muted } from './parts.js';
import { Day, Screen, Toolbar } from './screen.js';
import { tr } from '../lib/i18n.js';

const TABS = [{ id: 'followed', label: tr('Followed') }, { id: 'mine', label: tr('Mine') }];
const STATUS = [{ value: 'all', label: 'All' }, { value: 'unread', label: tr('Unread') }];
const ORDER = [{ value: 'activity', label: tr('Latest activity') }, { value: 'age', label: tr('Newest thread') }];
const SEARCH_MS = 300;

// What stays while one goes to a thread and comes back.
const kept = new WeakMap();

/** The pages read so far, and how to read more. */
function useThreads(server, services, filter) {
  const [state, setState] = useState({ threads: null, hasMore: false, cursor: null, busy: false, error: false });
  const asked = useRef(0);
  const held = useRef(state);
  held.current = state;
  const key = JSON.stringify(filter);
  const read = useCallback((more) => {
    asked.current += 1;
    const mine = asked.current;
    const before = more ? held.current : { threads: [], cursor: null };
    setState((s) => ({ ...s, busy: true, error: false }));
    services.threads.listFollowedThreads(threadQuery(filter, { offset: before.threads.length, cursor: before.cursor ?? undefined }))
      .then((r) => { if (mine === asked.current) setState({ threads: [...before.threads, ...r.threads], hasMore: r.hasMore, cursor: r.nextCursor ?? null, busy: false, error: false }); })
      .catch(() => { if (mine === asked.current) setState((s) => ({ ...s, busy: false, error: true })); });
  }, [key]);
  useEffect(() => {
    setState({ threads: null, hasMore: false, cursor: null, busy: true, error: false });
    const timer = setTimeout(() => read(false), filter.query ? SEARCH_MS : 0);
    return () => { asked.current += 1; clearTimeout(timer); };
  }, [key]);
  // A reply, an edit or a deletion: read again from the start.
  useEffect(() => {
    let timer = null;
    const stop = server.onEvent((event) => {
      if (!changesThreads(event, held.current.threads)) return;
      clearTimeout(timer);
      timer = setTimeout(() => read(false), 1000);
    });
    return () => { clearTimeout(timer); stop?.(); };
  }, [read]);
  const drop = (id, change) => setState((s) => ({ ...s, threads: s.threads?.flatMap((t) => (`${t.roomId} ${t.threadRootEventId}` === id ? (change ? [{ ...t, ...change }] : []) : [t])) ?? null }));
  return { ...state, more: () => read(true), retry: () => read(false), drop };
}

/** The first writer's face, with one other taking part. */
function People({ author, second }) {
  return h('span', { style: { position: 'relative', display: 'inline-flex', flex: 'none', marginInlineEnd: 4 } },
    h(Face, { person: author, size: 'sm' }),
    second ? h('span', { style: { position: 'absolute', insetInlineEnd: -7, bottom: -5, display: 'inline-flex', borderRadius: '50%', border: '2px solid var(--color-background)', transform: 'scale(0.7)' } }, h(Face, { person: second, size: 'xs' })) : null);
}

export function Threads({ server, services, route, narrow, onMenu, show }) {
  const remembered = kept.get(services) ?? { order: 'activity', query: '' };
  const [order, setOrder] = useState(remembered.order);
  const [query, setQuery] = useState(remembered.query);
  const [searchable, setSearchable] = useState(false);
  kept.set(services, { order, query });
  const who = useWho(server, services);
  const filter = { tab: route.tab, status: route.status, order, query: searchable ? query : '' };
  const list = useThreads(server, services, filter);
  useEffect(() => { let live = true; services.canSearch().then((yes) => { if (live) setSearchable(yes); }); return () => { live = false; }; }, []);
  const set = (change) => show(threadsPath({ tab: route.tab, status: route.status, ...change }));
  const failed = (text) => () => getApi().toast.error(text);
  const read = (row) => {
    services.readState.markThreadAsRead({ roomId: row.roomId, threadRootEventId: row.rootId, ...(row.latestId ? { upToEventId: row.latestId } : {}) })
      .then(() => list.drop(row.id, route.status === 'unread' ? null : { hasUnreadReplies: false }))
      .catch(failed(tr('The thread couldn’t be marked as read.')));
  };
  const unfollow = (row) => {
    services.threads.unfollowThread({ roomId: row.roomId, threadRootEventId: row.rootId })
      .then(() => list.drop(row.id)).catch(failed(tr('That couldn’t be saved.')));
  };

  const rows = (list.threads ?? []).map((t) => threadRow(t, { order, viewerId: server.viewerId }));
  const draw = (row) => {
    const author = who(row.authorId, row.author);
    const second = row.second ? who(row.second.id, row.second) : null;
    const when = row.at ? whenLabel(row.at) : '';
    return h('div', { key: row.id, 'data-thread': row.unread ? 'unread' : 'read' }, h(ListRow, {
      icon: h(People, { author, second }),
      title: h('span', { style: { fontWeight: row.unread ? 600 : 400, color: row.unread ? 'var(--color-foreground)' : muted } },
        row.unread ? h('span', { role: 'img', 'aria-label': tr('Unread'), style: { display: 'inline-block', width: 8, height: 8, borderRadius: 4, background: 'var(--color-primary)', marginInlineEnd: 8 } }) : null, row.text),
      subtitle: narrow ? [row.room, when].filter(Boolean).join(' · ') : undefined,
      meta: narrow ? undefined : [row.room, when],
      onClick: () => show(`r/${encodeURIComponent(row.roomId)}/t/${encodeURIComponent(row.rootId)}`),
      // A read row keeps the place of the button it doesn't need, so the columns line up.
      actions: [row.unread ? h(RowAction, { key: 'read', icon: 'check', label: tr('Mark as read'), onClick: () => read(row) }) : h('span', { key: 'none', style: { width: 28 } }),
        h(RowAction, { key: 'stop', icon: 'bell-off', label: tr('Stop following'), onClick: () => unfollow(row) })],
    }));
  };

  const loadMore = list.hasMore ? h('div', { key: 'more', style: { display: 'flex', justifyContent: 'center', padding: 12 } }, h(Button, { variant: 'ghost', size: 'sm', busy: list.busy, disabled: list.busy, onClick: list.more }, tr('Load more'))) : null;
  let body;
  if (list.error && !rows.length) body = h(EmptyState, { icon: 'alert-triangle', title: tr('The threads couldn’t be read'), actions: h(Button, { icon: 'refresh', onClick: list.retry }, tr('Retry')) });
  else if (list.threads === null || (list.busy && !rows.length)) body = h(Loading, { label: tr('Reading threads') });
  else if (!rows.length) {
    const none = filter.query ? { title: tr('No thread matches') } : route.status === 'unread' ? { title: tr('No unread thread') }
      : { title: route.tab === 'mine' ? tr('You follow no thread you started') : tr('You follow no thread yet'), description: tr('You follow a thread once you write in it, or with the bell above it.') };
    body = [h(EmptyState, { key: 'none', icon: 'messages', ...none }), loadMore];
  } else body = [byDay(rows, (r) => r.at).map((day) => h('section', { key: day.label, 'aria-label': day.label }, h(Day, null, day.label), h(List, { label: day.label }, day.items.map(draw)))), loadMore];

  return h(Screen, { title: tr('Threads'), narrow, onMenu,
    toolbar: [
      h('div', { key: 'tabs', style: { flex: 'none' } }, h(Tabs, { label: tr('Which threads'), value: route.tab, tabs: TABS, onChange: (tab) => set({ tab }) })),
      h(Toolbar, { key: 'bar' },
        searchable ? h('div', { key: 'search', style: { flex: '1 1 200px', minWidth: 0 } }, h(SearchInput, { value: query, onChange: setQuery, placeholder: tr('Search your threads…'), label: tr('Search your threads'), className: 'w-full' })) : null,
        h(Segmented, { label: tr('Read or unread'), value: route.status, options: STATUS, onChange: (status) => set({ status }) }),
        h(Select, { 'aria-label': tr('Order'), value: order, options: ORDER, onChange: setOrder })),
    ],
  }, body);
}
