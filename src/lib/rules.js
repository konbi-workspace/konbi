// What notifies a person, everywhere, in a group of rooms or in one conversation
// (Chatto's feature record 012). A narrower place may set its own, or take the wider's.
import { NotificationDeliveryMode as Mode } from '@chatto/client/api/notifications';

export const MODES = [
  { mode: Mode.OFF, label: 'Off' },
  { mode: Mode.UNREAD_BADGE, label: 'Unread mark only' },
  { mode: Mode.IN_APP_NOTIFICATION, label: 'Notification' },
  { mode: Mode.PUSH_NOTIFICATION, label: 'Notification and push' },
];
export const modeLabel = (mode) => MODES.find((m) => m.mode === mode)?.label ?? '';

const CAUSES = [
  { field: 'directMessages', label: 'Direct messages' },
  { field: 'roomInvitations', label: 'Invitations to a room' },
  { field: 'roomMessages', label: 'New messages in a room' },
  { field: 'directMentions', label: 'Mentions of you' },
  { field: 'replies', label: 'Replies to your messages' },
  { field: 'roleMentions', label: 'Mentions of your role' },
  { field: 'hereMentions', label: '@here' },
  { field: 'allMentions', label: '@all' },
  { field: 'followedThreads', label: 'Replies in threads you follow' },
  { field: 'reactions', label: 'Reactions to your messages' },
];

/** The causes that can happen at a place: { kind: 'server'|'roomGroup'|'room', direct }. */
export function causes({ kind, direct = false }) {
  return CAUSES.filter(({ field }) => {
    if (kind === 'server') return true;
    if (field === 'directMessages') return direct;
    if (field === 'roomMessages' || field === 'roomInvitations') return !direct;
    return true;
  });
}

const INHERIT = 'inherit';

/** One cause's choice and what can be chosen, from the library's scoped policy. */
export function choice(policy, field, kind) {
  const own = policy.overrides[field];
  const options = MODES.map((m) => ({ value: String(m.mode), label: m.label }));
  if (kind === 'server') return { value: String(own ?? policy.effective[field]), options };
  // What it takes from above is only known while it takes it.
  const inherited = own == null ? `Same as above: ${modeLabel(policy.effective[field])}` : 'Same as above';
  return { value: own == null ? INHERIT : String(own), options: [{ value: INHERIT, label: inherited }, ...options] };
}

/** A chosen value as the library saves it. */
export const saved = (value) => (value === INHERIT ? null : Number(value));

/** The places to choose from: everywhere, each group with its rooms, then direct messages. */
export function places(groups, directs) {
  const list = [{ value: 'server', label: 'Everywhere', path: 'notifications/settings', scope: { kind: 'server' } }];
  const add = (kind, id, label, direct = false) => list.push({ value: `${kind} ${id}`, label, direct, scope: { kind, id },
    path: `notifications/settings/${kind === 'roomGroup' ? 'group' : 'room'}/${encodeURIComponent(id)}` });
  for (const g of groups) {
    if (g.id !== 'other') add('roomGroup', g.id, `Group: ${g.name}`);
    for (const row of g.rows) add('room', row.id, `#${row.name}`);
  }
  for (const row of directs) add('room', row.id, `Direct message: ${row.name}`, true);
  return list;
}
