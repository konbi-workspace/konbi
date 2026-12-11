// Searching messages, in the conversation's place: words, filters kept while one reads
// a result, and the way to each message.
import { createElement as h, useCallback, useEffect, useRef, useState } from 'react';
import { Button, Checkbox, EmptyState, Input, List, ListRow, Loading, SearchInput, Segmented, Select, ToolbarButton } from '@plugin-host/ui';
import { whenLabel } from '../lib/notify.js';
import { availability, ORDERS, resultRow, searchRequest } from '../lib/search.js';
import { isPerson } from '../lib/suggest.js';
import { useWho } from './room.js';
import { Screen, Toolbar } from './screen.js';
import { Face, muted } from './parts.js';
import { tr } from '../lib/i18n.js';

const PAUSE_MS = 350;
const EMPTY = { text: '', roomId: '', authorId: '', since: '', until: '', files: false, order: 'relevance' };

// What was searched stays while one goes to a message and comes back.
const kept = new WeakMap();

function useAvailability(services) {
  const [state, setState] = useState(null);
  const check = useCallback(() => {
    setState(null);
    services.search.getStatus().then((s) => setState(availability(s.state)), () => setState('unavailable'));
  }, [services]);
  useEffect(check, [check]);
  return { state, check };
}

function useResults(services, filter) {
  const [found, setFound] = useState({ key: null, results: [], cursor: null, busy: false, error: false });
  const asked = useRef(0);
  const { request, problem } = searchRequest(filter);
  const key = request ? JSON.stringify(request) : null;
  const read = useCallback((cursor, before) => {
    asked.current += 1;
    const mine = asked.current;
    setFound((f) => ({ ...f, key, busy: true, error: false, ...(cursor ? {} : { results: [], cursor: null }) }));
    services.search.searchMessages({ ...request, cursor })
      .then((page) => { if (mine === asked.current) setFound({ key, results: [...before, ...page.results], cursor: page.nextCursor, busy: false, error: false }); })
      .catch(() => { if (mine === asked.current) setFound((f) => ({ ...f, busy: false, error: true })); });
  }, [key]);
  useEffect(() => {
    if (!key) return undefined;
    if (found.key === key && !found.error) return undefined;
    const timer = setTimeout(() => read(null, []), PAUSE_MS);
    return () => clearTimeout(timer);
  }, [key]);
  return { ...found, asking: !!request && (found.key !== key || (found.busy && !found.results.length)), idle: !request, problem,
    now: () => request && read(null, []), more: () => read(found.cursor, found.results) };
}

const DATE = { height: 32, width: 'auto', fontSize: 13 };
const field = (label, control) => h('label', { style: { display: 'inline-flex', alignItems: 'center', gap: 6, fontSize: 13, color: muted } }, label, control);

/** `all`: the menu's conversations; `route.room`: search this one. */
export function Search({ server, services, route, all, narrow, onMenu, show }) {
  const remembered = kept.get(services) ?? { filter: EMPTY, more: false, room: undefined };
  const [filter, setFilter] = useState(() => (route.room && remembered.room !== route.room ? { ...remembered.filter, roomId: route.room } : remembered.filter));
  const [open, setOpen] = useState(remembered.more);
  const [people, setPeople] = useState([]);
  kept.set(services, { filter, more: open, room: route.room });
  // The header's button of another room, while this page is open: search that one.
  const asked = useRef(route.room);
  useEffect(() => {
    if (route.room === asked.current) return;
    asked.current = route.room;
    if (route.room) setFilter((f) => ({ ...f, roomId: route.room }));
  }, [route.room]);
  const who = useWho(server, services);
  const { state, check } = useAvailability(services);
  const list = useResults(services, filter);
  useEffect(() => { let live = true; services.directory.listUsers('', 200).then((r) => { if (live) setPeople(r.members.filter(isPerson)); }).catch(() => {}); return () => { live = false; }; }, []);
  const set = (change) => setFilter((f) => ({ ...f, ...change }));

  const conversations = [...all.groups.flatMap((g) => g.rows), ...all.direct].filter((r) => !r.invited);
  const label = (r) => (r.kind === 'dm' ? r.name : `#${r.name}`);
  const names = new Map(conversations.map((r) => [r.id, label(r)]));
  const narrowed = [filter.roomId, filter.authorId, filter.since, filter.until, filter.files].filter(Boolean).length;

  const draw = (result) => {
    const row = resultRow(result, (id) => names.get(id));
    const author = who(row.actorId, row.actor);
    const when = row.at ? whenLabel(row.at) : '';
    const writer = row.inThread ? tr('{0} · in a thread', author.name) : author.name;
    return h('div', { key: row.id, 'data-result': row.id }, h(ListRow, {
      icon: h(Face, { person: author, size: 'sm' }), title: row.text,
      subtitle: narrow ? [writer, row.room, when].join(' · ') : writer,
      meta: narrow ? undefined : [row.room, when],
      onClick: () => show(row.path),
    }));
  };

  let body;
  if (state === null) body = h(Loading, { label: tr('Asking about search') });
  else if (state !== 'ready') {
    const text = state === 'off' ? { icon: 'search-off', title: tr('Search is switched off on this server') }
      : state === 'preparing' ? { icon: 'database', title: tr('Search is being prepared'), description: tr('The server is still reading the messages.') }
        : { icon: 'cloud-off', title: tr('Search isn’t available right now') };
    body = h(EmptyState, { ...text, actions: state === 'off' ? undefined : h(Button, { icon: 'refresh', onClick: check }, tr('Check again')) });
  } else if (list.problem) body = h(EmptyState, { icon: 'search', title: list.problem });
  else if (list.idle) body = h(EmptyState, { icon: 'search', title: tr('Search your messages'), description: tr('Words must all appear; put a phrase in "quotation marks".') });
  else if (list.error) body = h(EmptyState, { icon: 'alert-triangle', title: tr('The search didn’t work'), actions: h(Button, { icon: 'refresh', onClick: list.now }, tr('Retry')) });
  else if (list.asking) body = h(Loading, { label: tr('Searching') });
  else if (!list.results.length) body = h(EmptyState, { icon: 'search', title: tr('No message found'), description: narrowed ? tr('Fewer filters may find more.') : undefined });
  else {
    body = [h(List, { key: 'list', label: tr('Results') }, list.results.map(draw)),
      list.cursor ? h('div', { key: 'more', style: { display: 'flex', justifyContent: 'center', padding: 12 } }, h(Button, { variant: 'ghost', size: 'sm', busy: list.busy, disabled: list.busy, onClick: list.more }, tr('Load more'))) : null];
  }

  const filters = [
    h(Select, { key: 'room', 'aria-label': tr('Conversation'), value: filter.roomId, onChange: (roomId) => set({ roomId }),
      options: [{ value: '', label: tr('All conversations') }, ...conversations.map((r) => ({ value: r.id, label: label(r) }))] }),
    h(Select, { key: 'author', 'aria-label': tr('Writer'), value: filter.authorId, onChange: (authorId) => set({ authorId }),
      options: [{ value: '', label: tr('Anyone') }, ...people.map((p) => ({ value: p.id, label: p.id === server.viewerId ? tr('Me') : p.displayName || p.login }))] }),
    field(tr('From'), h(Input, { key: 'since', type: 'date', 'aria-label': tr('From date'), style: DATE, value: filter.since, onChange: (e) => set({ since: e.target.value }) })),
    field('to', h(Input, { key: 'until', type: 'date', 'aria-label': tr('To date'), style: DATE, value: filter.until, onChange: (e) => set({ until: e.target.value }) })),
    h(Checkbox, { key: 'files', label: tr('With a file'), checked: filter.files, onChange: (files) => set({ files }) }),
    narrowed ? h(Button, { key: 'clear', variant: 'ghost', size: 'sm', onClick: () => setFilter({ ...EMPTY, text: filter.text, order: filter.order }) }, tr('Clear filters')) : null,
  ];

  return h(Screen, { title: tr('Search'), narrow, onMenu,
    toolbar: state === 'ready' ? [
      h('form', { key: 'words', role: 'search', onSubmit: (e) => { e.preventDefault(); list.now(); }, style: { flex: 'none', display: 'flex', alignItems: 'center', gap: 8, padding: '10px 16px 0' } },
        h('div', { style: { flex: 1, minWidth: 0 } }, h(SearchInput, { value: filter.text, onChange: (text) => set({ text }), placeholder: tr('Search messages…'), label: tr('Search messages'), className: 'w-full' })),
        narrow ? h(ToolbarButton, { icon: 'adjustments-horizontal', label: narrowed ? tr('Filters ({0})', narrowed) : tr('Filters'), compact: true, active: open, onClick: () => setOpen(!open) }) : null),
      h(Toolbar, { key: 'bar' }, !narrow || open ? filters : null, h(Segmented, { label: tr('Order'), value: filter.order, options: ORDERS, onChange: (order) => set({ order }) })),
    ] : null,
  }, body);
}
