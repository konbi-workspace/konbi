// Suspensions from rooms (SPEC 8, M5): those in force, lifting one, and removing someone
// from a room, with or without keeping them out.
import { createElement as h, useEffect, useState } from 'react';
import { Badge, Button, EmptyState, Field, List, ListRow, Loading, RowAction, Select, Textarea } from '@plugin-host/ui';
import { MAX_REASON, SUSPENSIONS, removalProblem, suspension } from '../lib/admin-people.js';
import { getApi } from '../lib/host.js';
import { DM } from '../lib/rooms.js';
import { adminPath } from '../lib/route.js';
import { Finder, Person, bar, barText, body, failed, fields, note, problemLine, useDraft, useRead, when } from './admin-form.js';
import { useSubscription } from './hooks.js';
import { Panel } from './panel.js';
import { useWho } from './room.js';
import { Face } from './parts.js';
import { tr } from '../lib/i18n.js';

export function SuspensionList({ server, services, narrow, show }) {
  const store = services.adminSuspensions;
  const who = useWho(server, services);
  const { found, error } = useSubscription(store, store.get);
  useEffect(() => { void store.refresh(); }, [store]);
  const lift = async (s, name) => {
    const answer = await getApi().ui.prompt({
      title: tr('Let {0} back into #{1}?', name, s.room?.name ?? tr('the room')), confirmLabel: tr('Lift suspension'), cancelLabel: tr('Cancel'),
      fields: [{ name: 'reason', label: tr('Reason'), placeholder: tr('Why it is lifted'), required: true }],
    });
    const reason = String(answer?.reason ?? '').trim();
    if (!reason) return;
    await store.run((api) => api.liftSuspension({ roomId: s.roomId, userId: s.userId, reason: [...reason].slice(0, MAX_REASON).join('') }))
      .catch((err) => failed(tr('The suspension couldn’t be lifted.'), err));
  };
  const top = bar(barText(tr('People kept out of a room.')),
    h(Button, { key: 'new', size: 'sm', variant: 'secondary', icon: 'user-minus', onClick: () => show(adminPath('removal')) }, tr('Remove from a room')));
  const list = () => {
    if (!found) {
      return error ? h(EmptyState, { icon: 'alert-triangle', title: tr('The suspensions couldn’t be read'), actions: h(Button, { icon: 'refresh', onClick: () => store.refresh() }, tr('Retry')) })
        : h(Loading, { label: tr('Reading suspensions') });
    }
    if (!found.suspensions.length) return h(EmptyState, { icon: 'circle-check', title: tr('Nobody is suspended') });
    return h(List, { label: tr('Suspensions') }, found.suspensions.map((s) => {
      const person = who(s.userId, s.user);
      const name = person.name;
      const until = s.expiresAt ? tr('Until {0}', when(s.expiresAt)) : tr('Until lifted');
      return h(ListRow, {
        key: s.id, icon: h(Face, { person, size: 'sm' }), title: `${name} · #${s.room?.name ?? '?'}`,
        subtitle: [narrow ? until : null, s.reason, s.moderator ? tr('by {0}', s.moderator.displayName) : null].filter(Boolean).join(' · '),
        actions: [
          narrow ? null : h(Badge, { key: 'until', tone: 'warning' }, until),
          h(RowAction, { key: 'lift', icon: 'lock-open', label: tr('Lift the suspension of {0} from #{1}', name, s.room?.name ?? '?'), onClick: () => lift(s, name) }),
        ].filter(Boolean),
      });
    }));
  };
  return h('div', { style: { paddingBottom: 24 } }, top, list(),
    found?.hasMore ? h('p', { style: { margin: 0, padding: '10px 16px' } }, note(tr('The first {0} of {1} are shown.', found.suspensions.length, found.totalCount))) : null);
}

function Removal({ server, services, rooms, userId, roomId, done }) {
  const who = useWho(server, services);
  const known = useRead(() => (userId ? services.profile.batchGetUsers([userId]).then((list) => list[0] ?? null) : Promise.resolve(null)), userId);
  const [picked, setPicked] = useState(null);
  const { draft, set, busy, run } = useDraft({ room: roomId ?? '', reason: '', length: 'none' });
  const person = picked ?? (userId && known.value ? known.value : null);
  const channels = rooms.filter((r) => r.type !== DM);
  const room = channels.find((r) => r.id === draft.room);
  const problem = removalProblem({ person, room, reason: draft.reason });
  const remove = async (e) => {
    e.preventDefault();
    if (problem || busy) return;
    const name = who(person.id, person).name;
    const sure = await getApi().ui.confirm({ title: tr('Remove {0} from #{1}?', name, room.name),
      message: draft.length === 'none' ? tr('They can join again if the room lets them.') : tr('They can’t come back until the suspension ends or is lifted.'), confirmLabel: tr('Remove'), danger: true });
    if (!sure) return;
    run(async () => {
      await services.rooms.removeUser({ roomId: room.id, userId: person.id, reason: draft.reason.trim(), suspension: suspension(draft.length) });
      getApi().toast.success(tr('{0} was removed from #{1}.', name, room.name));
      void services.adminSuspensions.refresh();
      done();
    }, tr('{0} couldn’t be removed.', name));
  };
  return body(h('form', { key: 'form', onSubmit: remove, style: fields },
    person ? h(Person, { person: who(person.id, person) }, userId ? null : h(Button, { size: 'sm', variant: 'ghost', onClick: () => setPicked(null) }, tr('Change')))
      : userId ? (known.error ? problemLine(tr('The person couldn’t be read.')) : h(Loading, { label: tr('Reading the person') }))
        : h(Finder, { server, services, label: tr('Who'), button: tr('Choose'), bots: true, except: new Set([server.viewerId]), onPick: setPicked }),
    h(Field, { label: tr('Room') }, h(Select, { block: true, 'aria-label': tr('Room'), value: draft.room, options: [{ value: '', label: tr('Choose a room…') }, ...channels.map((r) => ({ value: r.id, label: `#${r.name}` }))], onChange: set('room') })),
    h(Field, { label: tr('Reason'), hint: tr('Kept with the suspension, for moderators.') }, h(Textarea, { value: draft.reason, onChange: set('reason'), rows: 3, maxLength: MAX_REASON, 'aria-label': tr('Reason') })),
    h(Field, { label: tr('Keep them out') }, h(Select, { block: true, 'aria-label': tr('Keep them out'), value: draft.length, options: SUSPENSIONS, onChange: set('length') })),
    person && room && draft.reason.trim() ? problemLine(problem) : null,
    h('div', null, h(Button, { type: 'submit', variant: 'destructive', busy, disabled: busy || !!problem }, tr('Remove')))));
}

/** Also opened from a room, by whoever may remove people from that room alone. */
export function ModerationPanel({ server, services, route, access, rooms, narrow, show }) {
  const { id, room } = route.edit;
  // Opened from a room, it closes onto that room.
  const close = () => show(room ? `r/${encodeURIComponent(room)}` : adminPath('moderation'));
  const may = access.moderation || !!room;
  return h(Panel, { title: tr('Remove from a room'), narrow, onClose: close },
    may ? h(Removal, { key: `${id} ${room ?? ''}`, server, services, rooms, userId: id || null, roomId: room, done: close })
      : h(EmptyState, { icon: 'lock', title: tr('Administrator powers are needed') }));
}
