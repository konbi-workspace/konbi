// Inviting people to a room, beside it; and, for the one invited, the room's own page
// until they answer.
import { createElement as h, useEffect, useState } from 'react';
import { Button, Chip, EmptyState, List, ListRow, Loading, SearchInput } from '@plugin-host/ui';
import { getApi } from '../lib/host.js';
import { inviteAll, untilLabel } from '../lib/invites.js';
import { isPerson } from '../lib/suggest.js';
import { useReactive } from './hooks.js';
import { Panel } from './panel.js';
import { useWho } from './room.js';
import { Face, line, muted } from './parts.js';
import { tr } from '../lib/i18n.js';

const SEARCH_MS = 250;

export function InvitePanel({ server, services, roomId, name, narrow, onClose, onBack }) {
  const [query, setQuery] = useState('');
  const [found, setFound] = useState(null);
  const [chosen, setChosen] = useState([]);
  const [busy, setBusy] = useState(false);
  const who = useWho(server, services);
  const store = server.rooms.members(roomId);
  useEffect(() => { store.ensureLoaded(); }, [store]);
  const inside = useReactive(() => new Set(store.members.map((m) => m.id)), [store]);
  useEffect(() => {
    let live = true;
    const timer = setTimeout(() => services.directory.listUsers(query.trim(), 30)
      .then((r) => { if (live) setFound(r.members.filter((m) => isPerson(m) && !m.bot && !m.isBot && m.id !== server.viewerId)); })
      .catch(() => { if (live) setFound(false); }), query ? SEARCH_MS : 0);
    return () => { live = false; clearTimeout(timer); };
  }, [query]);

  const toggle = (member) => setChosen((list) => (list.some((m) => m.id === member.id) ? list.filter((m) => m.id !== member.id) : [...list, member]));
  const send = async () => {
    setBusy(true);
    const { sent, failed } = await inviteAll(chosen, (id) => services.invitations.createInvitation(roomId, id));
    setBusy(false);
    setChosen(failed);
    if (sent) getApi().toast.success(sent === 1 ? tr('Invitation sent.') : tr('{0} invitations sent.', sent));
    if (failed.length) getApi().toast.error(failed.length === 1 ? tr('{0} couldn’t be invited.', failed[0].displayName || failed[0].login) : tr('{0} people couldn’t be invited.', failed.length));
    else onClose();
  };
  const row = (member) => {
    const person = who(member.id, member);
    const here = !!inside?.has(member.id);
    const on = chosen.some((m) => m.id === member.id);
    return h(ListRow, { key: member.id, icon: h(Face, { person, size: 'sm' }), title: person.name, subtitle: here ? tr('Already in the room') : `@${member.login}`,
      selected: on, ...(here ? {} : { checked: on, onCheck: () => toggle(member), checkLabel: tr('Choose {0}', person.name), onClick: () => toggle(member) }) });
  };

  return h(Panel, { title: tr('Invite to #{0}', name), narrow, onClose, onBack,
    toolbar: h('div', { style: { flex: 'none', display: 'flex', flexDirection: 'column', gap: 8, padding: '10px 14px', borderBottom: line } },
      h(SearchInput, { value: query, onChange: setQuery, placeholder: tr('Search people…'), label: tr('Search people to invite'), className: 'w-full' }),
      chosen.length ? h('div', { style: { display: 'flex', flexWrap: 'wrap', gap: 6 } }, chosen.map((m) => h(Chip, { key: m.id, label: who(m.id, m).name, onRemove: () => toggle(m), removeLabel: tr('Leave out {0}', who(m.id, m).name) }))) : null,
      h('div', { style: { display: 'flex', alignItems: 'center', gap: 10 } },
        h('span', { style: { flex: 1, fontSize: 12, color: muted } }, tr('An invitation lasts 7 days.')),
        h(Button, { size: 'sm', icon: 'send', busy, disabled: busy || !chosen.length, onClick: send }, tr('Invite')))) },
  found === null ? h(Loading, { label: tr('Looking for people') })
    : found === false ? h(EmptyState, { icon: 'alert-triangle', title: tr('People couldn’t be looked up') })
      : !found.length ? h(EmptyState, { icon: 'users', title: query ? tr('Nobody by that name') : tr('Nobody else is here yet') })
        : h(List, { label: tr('People') }, found.map(row)));
}

/** `room`: the library's room with the viewer's invitation. */
export function Invitation({ server, services, room, onJoined, onDeclined }) {
  const [busy, setBusy] = useState(null);
  const who = useWho(server, services);
  const invitation = room.viewerInvitation;
  const sender = who(invitation.senderId, server.projection.users.get(invitation.senderId)?.user);
  const accept = () => {
    setBusy('accept');
    services.invitations.acceptInvitation(invitation.id).then(() => onJoined(room.id))
      .catch(() => { setBusy(null); getApi().toast.error(tr('The invitation couldn’t be accepted. It may have ended.')); });
  };
  const decline = async () => {
    const sure = await getApi().ui.confirm({ title: tr('Decline the invitation to #{0}?', room.name),
      message: room.viewerCanJoinRoom ? tr('You can still join the room from “Browse rooms”.') : tr('To join later you’ll need a new invitation.'), confirmLabel: tr('Decline') });
    if (!sure) return;
    setBusy('decline');
    services.invitations.declineInvitation(invitation.id).then(onDeclined)
      .catch(() => { setBusy(null); getApi().toast.error(tr('The invitation couldn’t be declined.')); });
  };
  return h(EmptyState, { icon: 'user-plus', title: tr('{0} invited you to #{1}', sender.name, room.name),
    description: [room.description, tr('The invitation holds {0}.', untilLabel(invitation.expiresAt))].filter(Boolean).join(' · '),
    actions: h('div', { style: { display: 'flex', gap: 8 } },
      h(Button, { icon: 'check', busy: busy === 'accept', disabled: !!busy || !invitation.viewerCanAccept, onClick: accept }, tr('Accept invitation')),
      h(Button, { variant: 'secondary', busy: busy === 'decline', disabled: !!busy, onClick: decline }, tr('Decline'))) });
}
