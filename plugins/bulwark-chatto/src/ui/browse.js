// Finding rooms and starting direct messages (SPEC 7.1), in the conversation's place.
import { createElement as h, useEffect, useState } from 'react';
import { Button, EmptyState, Icon, List, ListRow, Loading, SearchInput, ToolbarButton } from '@plugin-host/ui';
import { getApi } from '../lib/host.js';
import { matching } from '../lib/rooms.js';
import { isPerson } from '../lib/suggest.js';
import { useWho } from './room.js';
import { Screen } from './screen.js';
import { Face, line, muted } from './parts.js';
import { tr } from '../lib/i18n.js';

function Searched({ query, onQuery, placeholder, children, ...screen }) {
  return h(Screen, { ...screen, toolbar: h('div', { style: { flex: 'none', padding: '10px 16px', borderBottom: line } }, h(SearchInput, { value: query, onChange: onQuery, placeholder, label: placeholder, className: 'w-full' })) }, children);
}

/** Every room one may see: open the ones joined, join the others. */
export function BrowseRooms({ services, rooms, narrow, onMenu, onOpen, onNew }) {
  const [query, setQuery] = useState('');
  const [joining, setJoining] = useState(null);
  const found = matching(rooms, query);
  const join = (room) => {
    setJoining(room.id);
    services.rooms.joinRoom(room.id).then(() => onOpen(room.id))
      .catch(() => { setJoining(null); getApi().toast.error(tr('#{0} couldn’t be joined.', room.name)); });
  };
  const actions = onNew ? h(Button, { size: 'sm', icon: 'plus', onClick: onNew }, tr('New room')) : null;
  return h(Searched, { title: tr('Browse rooms'), narrow, onMenu, actions, query, onQuery: setQuery, placeholder: tr('Search rooms…') },
    found.length ? h(List, { label: tr('Rooms') }, found.map((room) => h(ListRow, {
      key: room.id, icon: h(Icon, { name: 'hash' }), title: room.name, subtitle: room.description || undefined,
      onClick: room.viewerIsMember ? () => onOpen(room.id) : undefined,
      actions: room.viewerIsMember ? h('span', { style: { fontSize: 12, color: muted } }, tr('Joined'))
        : h(Button, { size: 'sm', busy: joining === room.id, disabled: !!joining, onClick: () => join(room) }, tr('Join')),
    }))) : h(EmptyState, { icon: 'hash', title: query ? tr('No room by that name') : tr('No rooms to show') }));
}

const SEARCH_MS = 250;
const MOST = 8;                                           // others in one direct message

/** Choose who to write to: one person, several, or nobody (notes to self). */
export function NewMessage({ server, services, narrow, onMenu, onOpen }) {
  const [query, setQuery] = useState('');
  const [found, setFound] = useState(null);
  const [chosen, setChosen] = useState([]);               // member views, in the order chosen
  const [busy, setBusy] = useState(false);
  const who = useWho(server, services);
  useEffect(() => {
    let live = true;
    const timer = setTimeout(() => services.directory.listUsers(query.trim(), 30)
      .then((r) => { if (live) setFound(r.members.filter((m) => isPerson(m) && m.id !== server.viewerId)); })
      .catch(() => { if (live) setFound(false); }), query ? SEARCH_MS : 0);
    return () => { live = false; clearTimeout(timer); };
  }, [query]);

  const start = (ids) => {
    setBusy(true);
    services.rooms.startDM(ids).then((room) => onOpen(room.id))
      .catch(() => { setBusy(false); getApi().toast.error(tr('The direct message couldn’t be started.')); });
  };
  const toggle = (member) => setChosen((list) => (list.some((m) => m.id === member.id) ? list.filter((m) => m.id !== member.id) : list.length >= MOST ? list : [...list, member]));
  const names = chosen.map((m) => who(m.id, m).name).join(', ');
  const person = (member) => {
    const shown = who(member.id, member);
    const on = chosen.some((m) => m.id === member.id);
    return h(ListRow, { key: member.id, icon: h(Face, { person: shown, size: 'sm' }), title: shown.name, subtitle: `@${member.login}`,
      selected: on, checked: on, onCheck: () => toggle(member), checkLabel: tr('Choose {0}', shown.name), onClick: () => toggle(member) });
  };
  const footer = h('div', { style: { flex: 'none', display: 'flex', alignItems: 'center', gap: 10, padding: narrow ? '8px' : '10px 16px', borderTop: line } },
    h('span', { 'data-testid': 'chosen', style: { flex: 1, minWidth: 0, fontSize: 13, color: muted, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' } }, names ? tr('To {0}', names) : tr('Choose one person or several.')),
    h(Button, { icon: 'send', busy, disabled: !chosen.length, onClick: () => start(chosen.map((m) => m.id)) }, tr('Start')));

  return h(Searched, { title: tr('New message'), narrow, onMenu, query, onQuery: setQuery, placeholder: tr('Search people…'), footer },
    h(List, { label: tr('People') },
      // Its sign stands where the others' faces do, past the room their boxes take.
      query ? null : h(ListRow, { key: 'self', icon: h('span', { style: { display: 'flex', justifyContent: 'flex-end', width: 56, color: muted } },
        h('span', { style: { display: 'flex', justifyContent: 'center', width: 28 } }, h(Icon, { name: 'notebook' }))), title: tr('Notes to self'), subtitle: tr('Only you can read these.'), onClick: busy ? undefined : () => start([server.viewerId]) }),
      (found || []).map(person)),
    found === null ? h(Loading, { label: tr('Looking for people') })
      : found === false ? h(EmptyState, { icon: 'alert-triangle', title: tr('People couldn’t be looked up') })
        : !found.length ? h(EmptyState, { icon: 'users', title: query ? tr('Nobody by that name') : tr('Nobody else is here yet') }) : null);
}
