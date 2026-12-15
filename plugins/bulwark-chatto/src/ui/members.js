// Who is in a room, and one person's profile, beside the conversation.
import { createElement as h, useEffect, useState } from 'react';
import { Button, DetailList, DetailRow, EmptyState, Loading, SearchInput } from '@plugin-host/ui';
import { dateLabel } from '../lib/timeline.js';
import { getApi } from '../lib/host.js';
import { localTime, memberGroups, MOST_SHOWN } from '../lib/people.js';
import { renderMessage } from '../lib/markdown.js';
import { customStatus } from '../lib/status.js';
import { presenceName } from '../lib/rooms.js';
import * as view from '../lib/view.js';
import { useReactive, useSubscription } from './hooks.js';
import { Panel } from './panel.js';
import { useWho } from './room.js';
import { Face, StatusMark, line, mix, muted, plainButton } from './parts.js';
import { tr } from '../lib/i18n.js';

const ellipsis = { overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap', minWidth: 0 };

function Member({ person, status, onClick }) {
  const [over, setOver] = useState(false);
  return h('button', { type: 'button', 'data-member': person.login, onClick, onMouseEnter: () => setOver(true), onMouseLeave: () => setOver(false),
    style: { ...plainButton, display: 'flex', alignItems: 'center', gap: 10, width: '100%', boxSizing: 'border-box', padding: '6px 14px', background: over ? mix('--color-muted', 60) : 'transparent' } },
  h(Face, { person, size: 'sm', presence: true }),
  h('span', { style: { flex: 1, minWidth: 0 } },
    h('span', { style: { display: 'flex', alignItems: 'center', gap: 6 } }, h('span', { style: { ...ellipsis, fontSize: 14 } }, person.name), h(StatusMark, { status })),
    h('span', { style: { ...ellipsis, display: 'block', fontSize: 12, color: muted } }, status?.text || `@${person.login}`)));
}

export function MembersPanel({ server, services, roomId, narrow, onClose, onPerson, onInvite }) {
  const [query, setQuery] = useState('');
  const [all, setAll] = useState({});                     // groups shown in full
  const who = useWho(server, services);
  const store = server.rooms.members(roomId);
  useEffect(() => { store.ensureLoaded(); }, [store]);
  const data = useReactive(() => {
    const presence = (m) => server.presence.get(m.id) ?? m.presenceStatus;
    const members = store.members;
    return { groups: memberGroups(members, { query, presence }), count: store.totalCount, loading: store.isInitialLoading,
      more: store.isBackgroundLoading, error: !!store.loadError, statuses: new Map(members.map((m) => [m.id, customStatus(server.projection.users.get(m.id)?.user ?? m)])) };
  }, [store, query]);

  let body;
  if (!data || (data.loading && !data.groups.length)) body = h(Loading, { label: tr('Reading members') });
  else if (data.error && !data.groups.length) body = h(EmptyState, { icon: 'alert-triangle', title: tr('The members couldn’t be read'), actions: h(Button, { icon: 'refresh', onClick: () => store.loadInitial() }, tr('Retry')) });
  else if (!data.groups.length) body = h(EmptyState, { icon: 'users', title: query ? tr('Nobody by that name') : tr('Nobody here') });
  else {
    body = [data.groups.map((group) => h('section', { key: group.id, 'aria-label': group.label },
      h('h2', { style: { margin: 0, padding: '12px 14px 4px', fontSize: 12, fontWeight: 600, color: muted } }, `${group.label} (${group.members.length})`),
      group.members.slice(0, all[group.id] ? undefined : MOST_SHOWN).map((m) => h(Member, { key: m.id, person: who(m.id, m), status: data.statuses.get(m.id), onClick: () => onPerson(m.id) })),
      !all[group.id] && group.members.length > MOST_SHOWN ? h('div', { style: { display: 'flex', justifyContent: 'center', padding: 8 } }, h(Button, { variant: 'ghost', size: 'sm', onClick: () => setAll({ ...all, [group.id]: true }) }, tr('Show all {0}', group.members.length))) : null)),
    data.more ? h(Loading, { key: 'more', label: tr('Reading more') }) : null];
  }
  return h(Panel, { title: data?.count ? tr('Members ({0})', data.count) : tr('Members'), narrow, onClose,
    toolbar: h('div', { style: { flex: 'none', display: 'flex', gap: 8, padding: '10px 14px', borderBottom: line } },
      h('div', { style: { flex: 1, minWidth: 0 } }, h(SearchInput, { value: query, onChange: setQuery, placeholder: tr('Search members…'), label: tr('Search members'), className: 'w-full' })),
      onInvite ? h(Button, { size: 'sm', variant: 'secondary', icon: 'user-plus', onClick: onInvite }, tr('Invite')) : null) }, body);
}

/** One person: who they are, what they say about themselves, and writing to them. */
export function ProfilePanel({ server, services, userId, narrow, onClose, onBack, onOpen, onRemove, maySend }) {
  const [read, setRead] = useState({ id: null, member: null });
  const [attempt, setAttempt] = useState(0);
  const [busy, setBusy] = useState(false);
  const [, setMinute] = useState(0);
  const addresses = useSubscription(services.people, () => services.people.addresses);
  useEffect(() => {
    let live = true;
    services.directory.getUser(userId)
      .then((member) => { if (live) setRead({ id: userId, member: member ?? false }); })
      .catch(() => { if (live) setRead({ id: userId, member: null, error: true }); });
    return () => { live = false; };
  }, [userId, attempt]);
  // A change of theirs is read again: the live notice doesn't carry every field (a time
  // zone shared or withdrawn).
  useEffect(() => server.onEvent((event) => {
    if (event?.event?.case === 'userProfileChanged' && event.event.value?.userId === userId) setAttempt((n) => n + 1);
  }), [server, userId]);
  useEffect(() => { const timer = setInterval(() => setMinute((n) => n + 1), 30_000); return () => clearInterval(timer); }, []);
  // As they are now, over what was read.
  const live = useReactive(() => {
    const user = server.projection.users.get(userId)?.user;
    return { user, presence: server.presence.get(userId) };
  }, [server, userId]);

  const panel = (body) => h(Panel, { title: tr('Profile'), narrow, onClose, onBack }, body);
  if (read.id !== userId) return panel(h(Loading, { label: tr('Reading the profile') }));
  if (read.error) return panel(h(EmptyState, { icon: 'alert-triangle', title: tr('The profile couldn’t be read'), actions: h(Button, { icon: 'refresh', onClick: () => { setRead({ id: null }); setAttempt((n) => n + 1); } }, tr('Retry')) }));
  if (!read.member || read.member.deleted) return panel(h(EmptyState, { icon: 'user-off', title: tr('This account isn’t there any more') }));

  // The time zone from the read alone: it is the one that says when it is withdrawn.
  const member = { ...read.member, ...live?.user, timezone: read.member.timezone };
  const person = view.person(userId, member, { addresses, presence: live?.presence, picture: services.avatars.address(member.avatarUrl) });
  const status = customStatus(member);
  const time = localTime(member.timezone);
  const self = userId === server.viewerId;
  const write = () => {
    setBusy(true);
    services.rooms.startDM([userId]).then((room) => onOpen(room.id)).catch(() => getApi().toast.error(tr('The direct message couldn’t be started.'))).finally(() => setBusy(false));
  };
  const copy = () => Promise.resolve(window.navigator.clipboard?.writeText(userId) ?? Promise.reject(new Error('no clipboard')))
    .then(() => getApi().toast.success(tr('User ID copied.'))).catch(() => getApi().toast.error(tr('The ID couldn’t be copied.')));
  const presence = { online: tr('Online'), away: tr('Away'), busy: tr('Do not disturb'), offline: tr('Offline') }[person.presence ?? presenceName(live?.presence)];

  return panel(h('div', { 'data-profile': member.login, style: { padding: '20px 16px', display: 'flex', flexDirection: 'column', alignItems: 'center', gap: 4 } },
    h(Face, { person, size: 'lg', presence: true }),
    h('h2', { style: { margin: '8px 0 0', fontSize: 17, fontWeight: 600, textAlign: 'center', overflowWrap: 'anywhere' } }, person.name),
    h('div', { style: { fontSize: 13, color: muted } }, [`@${member.login}`, member.bot || member.isBot ? tr('Bot') : null, presence].filter(Boolean).join(' · ')),
    status ? h('div', { style: { fontSize: 14, textAlign: 'center' } }, `${status.emoji} ${status.text}`) : null,
    h('div', { style: { display: 'flex', flexWrap: 'wrap', justifyContent: 'center', gap: 8, margin: '12px 0' } },
      maySend || self ? h(Button, { icon: 'message', busy, disabled: busy, onClick: write }, self ? tr('Notes to self') : tr('Message')) : null,
      onRemove && !self ? h(Button, { variant: 'secondary', icon: 'user-minus', onClick: onRemove }, tr('Remove from room')) : null,
      h(Button, { variant: 'ghost', icon: 'copy', onClick: copy }, tr('Copy user ID'))),
    h('div', { style: { alignSelf: 'stretch' } },
      time || member.createdAt ? h(DetailList, null,
        time ? h(DetailRow, { label: tr('Local time') }, `${time} (${member.timezone})`) : null,
        member.createdAt ? h(DetailRow, { label: tr('Joined') }, dateLabel(new Date(member.createdAt), { day: 'numeric', month: 'long', year: 'numeric' })) : null) : null,
      member.bio ? h('section', { 'aria-label': tr('About'), style: { marginTop: 16, borderTop: line, paddingTop: 12 } },
        h('h3', { style: { margin: '0 0 6px', fontSize: 12, fontWeight: 600, color: muted } }, tr('About')),
        h('div', { className: 'chat-body', style: { lineHeight: 1.5, overflowWrap: 'anywhere' } }, renderMessage(member.bio, { openLink: (url) => Promise.resolve(getApi().ui.openExternalUrl(url)).catch(() => {}) }))) : null)));
}
