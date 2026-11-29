// A new room, in the conversation's place (SPEC 7.1): for those the server lets create
// one, which on konbi is everyone. What else a room has is set under Administration by
// those who manage rooms.
import { createElement as h } from 'react';
import { Button, EmptyState, Field, Input, Select, Textarea } from '@plugin-host/ui';
import { roomProblem } from '../lib/admin.js';
import { createRoom } from '../lib/new-room.js';
import { useDraft } from './admin-form.js';
import { line } from './parts.js';
import { Screen } from './screen.js';

/** `groups`: [{ id, name }] one may create rooms in; `groupId`: the one asked for. */
export function NewRoom({ services, groups, groupId, narrow, onMenu, onOpen }) {
  const { draft, set, busy, run } = useDraft({ name: '', description: '', group: '' });
  const group = [draft.group, groupId].find((id) => groups.some((g) => g.id === id)) ?? groups[0]?.id;
  const problem = roomProblem(draft);
  const create = (e) => {
    e.preventDefault();
    if (problem || busy || !group) return;
    run(() => createRoom(services.rooms, { ...draft, group }).then(onOpen), 'The room couldn’t be created.');
  };
  return h(Screen, { title: 'New room', narrow, onMenu },
    !group ? h(EmptyState, { icon: 'lock', title: 'You can’t create rooms', description: 'Ask someone who manages the server.' })
      : h('form', { onSubmit: create, style: { maxWidth: 520, padding: '20px 16px 32px', display: 'flex', flexDirection: 'column', gap: 16 } },
        h(Field, { label: 'Name', hint: 'At most 30 characters, different from every other room’s.' }, h(Input, { value: draft.name, onChange: set('name'), 'aria-label': 'Name', autoComplete: 'off', autoFocus: true })),
        h(Field, { label: 'Description', hint: 'What the room is for. Optional.' }, h(Textarea, { value: draft.description, onChange: set('description'), rows: 3, 'aria-label': 'Description' })),
        groups.length > 1 ? h(Field, { label: 'Group' }, h(Select, { 'aria-label': 'Group', value: group, onChange: set('group'), options: groups.map((g) => ({ value: g.id, label: g.name })) })) : null,
        draft.name.trim() && problem ? h('p', { role: 'alert', style: { margin: 0, fontSize: 13, color: 'var(--color-destructive)' } }, problem) : null,
        h('div', { style: { borderTop: line, paddingTop: 16 } }, h(Button, { type: 'submit', busy, disabled: busy || !!problem }, 'Create room'))));
}
