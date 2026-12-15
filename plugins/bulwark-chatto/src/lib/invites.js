// Invitations to a room (Chatto's feature record 051), as plain values.
import { dateLabel } from './timeline.js';
import { appLocale, tr } from './i18n.js';

/** "until 5 December", from the invitation's end. */
export function untilLabel(date, locale = appLocale()) {
  return date && !Number.isNaN(date.getTime()) ? tr('until {0}', dateLabel(date, { day: 'numeric', month: 'long' }, locale)) : '';
}

/** Sends one invitation after the other. What failed stays to be sent again. */
export async function inviteAll(people, send) {
  const failed = [];
  for (const person of people) {
    try { await send(person.id); } catch { failed.push(person); }
  }
  return { sent: people.length - failed.length, failed };
}
