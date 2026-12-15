// What notifies a person, everywhere, in a group of rooms or in one conversation
// (Chatto's feature record 012). A narrower place may set its own, or take the wider's.
import { NotificationDeliveryMode as Mode } from '@chatto/client/api/notifications';
import { tr } from './i18n.js';

export const MODES = [
  { mode: Mode.OFF, label: tr('Off') },
  { mode: Mode.UNREAD_BADGE, label: tr('Unread mark only') },
  { mode: Mode.IN_APP_NOTIFICATION, label: tr('Notification') },
  { mode: Mode.PUSH_NOTIFICATION, label: tr('Notification and push') },
];
export const modeLabel = (mode) => MODES.find((m) => m.mode === mode)?.label ?? '';

const CAUSES = [
  { field: 'directMessages', label: tr('Direct messages') },
  { field: 'roomInvitations', label: tr('Invitations to a room') },
  { field: 'roomMessages', label: tr('New messages in a room') },
  { field: 'directMentions', label: tr('Mentions of you') },
  { field: 'replies', label: tr('Replies to your messages') },
  { field: 'roleMentions', label: tr('Mentions of your role') },
  { field: 'hereMentions', label: '@here' },
  { field: 'allMentions', label: '@all' },
  { field: 'followedThreads', label: tr('Replies in threads you follow') },
  { field: 'reactions', label: tr('Reactions to your messages') },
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
  const inherited = own == null ? tr('Same as above: {0}', modeLabel(policy.effective[field])) : tr('Same as above');
  return { value: own == null ? INHERIT : String(own), options: [{ value: INHERIT, label: inherited }, ...options] };
}

/** A chosen value as the library saves it. */
export const saved = (value) => (value === INHERIT ? null : Number(value));

/** The places to choose from: everywhere, each group with its rooms, then direct messages. */
export function places(groups, directs) {
  const list = [{ value: 'server', label: tr('Everywhere'), path: 'notifications/settings', scope: { kind: 'server' } }];
  const add = (kind, id, label, direct = false) => list.push({ value: `${kind} ${id}`, label, direct, scope: { kind, id },
    path: `notifications/settings/${kind === 'roomGroup' ? 'group' : 'room'}/${encodeURIComponent(id)}` });
  for (const g of groups) {
    if (g.id !== 'other') add('roomGroup', g.id, tr('Group: {0}', g.name));
    for (const row of g.rows) add('room', row.id, `#${row.name}`);
  }
  for (const row of directs) add('room', row.id, tr('Direct message: {0}', row.name), true);
  return list;
}
