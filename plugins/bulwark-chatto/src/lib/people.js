// A room's members and one person's profile (Chatto's feature records 022 and 025),
// as plain values.
import { hourOptions } from './timeline.js';
import { appLocale, tr } from './i18n.js';
const OFFLINE = new Set([0, 4, 5]);                       // unset, offline, look offline
export const MOST_SHOWN = 200;                            // in one group, before "more"

const name = (m) => m.displayName || m.login;

/**
 * Members as Online, Bots and Offline, each by name; a group without anyone is left out.
 * `presence(member)`: their presence as it is now.
 */
export function memberGroups(members, { query = '', presence = (m) => m.presenceStatus } = {}) {
  const wanted = query.trim().replace(/^@/, '').toLocaleLowerCase();
  const found = members.filter((m) => !m.deleted && `${m.displayName} ${m.login}`.toLocaleLowerCase().includes(wanted))
    .sort((a, b) => name(a).localeCompare(name(b)));
  const bot = (m) => !!(m.isBot || m.bot);
  const people = found.filter((m) => !bot(m));
  return [
    { id: 'online', label: tr('Online'), members: people.filter((m) => !OFFLINE.has(presence(m) ?? 0)) },
    { id: 'bots', label: tr('Bots'), members: found.filter(bot) },
    { id: 'offline', label: tr('Offline'), members: people.filter((m) => OFFLINE.has(presence(m) ?? 0)) },
  ].filter((g) => g.members.length);
}

/** The time where a person is, when they share their zone: "14:05". Null otherwise. */
export function localTime(timezone, now = new Date(), locale = appLocale()) {
  if (!timezone) return null;
  try { return new Intl.DateTimeFormat(locale, { timeZone: timezone, hour: '2-digit', minute: '2-digit', ...hourOptions() }).format(now); } catch { return null; }
}
