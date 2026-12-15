// What a conversation shows, from the library's timeline events: day rules, the "New"
// rule, system lines and messages (grouped by person). No React, no server.
import { appLocale, tr } from './i18n.js';

export const GROUP_MINUTES = 5;

// The time zone and 12 or 24 hours of one's settings; the device's without them.
let zone;
let cycle;

const knownZone = (name) => { try { new Intl.DateTimeFormat('en', { timeZone: name }); return true; } catch { return false; } };

export function setTimePreference(preference = {}) {
  zone = preference.zone && knownZone(preference.zone) ? preference.zone : undefined;
  cycle = preference.cycle;
}

/** `options` for Intl with one's zone, and one's hours where a time shows. */
export const timeOptions = (options = {}) => ({ ...options, ...(zone ? { timeZone: zone } : {}), ...(cycle && (options.hour || options.timeStyle) ? { hourCycle: cycle } : {}) });
/** Only one's hours: for a time in someone else's zone. */
export const hourOptions = () => (cycle ? { hourCycle: cycle } : {});

export const dateLabel = (date, options, locale = appLocale()) => date.toLocaleDateString(locale, timeOptions(options));
export const dateTimeLabel = (date, options = { dateStyle: 'medium', timeStyle: 'short' }, locale = appLocale()) => date.toLocaleString(locale, timeOptions(options));

const pad = (n) => String(n).padStart(2, '0');
export function dayKey(date) {
  if (!zone) return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`;
  const parts = Object.fromEntries(new Intl.DateTimeFormat('en-US', { timeZone: zone, year: 'numeric', month: '2-digit', day: '2-digit' }).formatToParts(date).map((p) => [p.type, p.value]));
  return `${parts.year}-${parts.month}-${parts.day}`;
}

export function dayLabel(date, now = new Date(), locale = appLocale()) {
  const key = dayKey(date);
  const today = dayKey(now);
  if (key === today) return tr('Today');
  const [y, m, d] = today.split('-').map(Number);
  if (key === new Date(Date.UTC(y, m - 1, d - 1)).toISOString().slice(0, 10)) return tr('Yesterday');
  return dateLabel(date, { weekday: 'long', day: 'numeric', month: 'long', ...(key.slice(0, 4) === today.slice(0, 4) ? {} : { year: 'numeric' }) }, locale);
}

export const timeLabel = (date, locale = appLocale()) => date.toLocaleTimeString(locale, timeOptions({ hour: '2-digit', minute: '2-digit' }));
/** Whether `after` lies before everything in the window: the first new message may be older. */
export const beforeWindow = (after, events) => !!after && events.length > 0 && new Date(events[0].createdAt) > new Date(after);
/** The time without AM or PM, for the narrow column beside grouped messages. */
export const clockLabel = (date, locale = appLocale()) => new Intl.DateTimeFormat(locale, timeOptions({ hour: '2-digit', minute: '2-digit' }))
  .formatToParts(date).filter((p) => p.type !== 'dayPeriod').map((p) => p.value).join('').trim();

const SYSTEM = {
  userJoinedRoom: (who) => tr('{0} joined', who),
  userLeftRoom: (who) => tr('{0} left', who),
  roomCreated: (who) => tr('{0} created the room', who),
  roomUpdated: (who) => tr('{0} changed the room', who),
  roomArchived: (who) => tr('{0} archived the room', who),
  roomUnarchived: (who) => tr('{0} brought the room back', who),
  callStarted: (who) => tr('{0} started a call', who),
  callEnded: () => tr('The call ended'),
};
const MEMBERSHIP = new Set(['userJoinedRoom', 'userLeftRoom']);
// A room's making and setting up say nothing to its readers: the welcome at its top does.
const SILENT = new Set(['roomCreated', 'roomUpdated']);

export const systemText = (kind, who) => SYSTEM[kind]?.(who) ?? null;

/** Does the message name the viewer, or everyone? Code is not read. */
export function mentions(body, login) {
  if (!body || !login) return false;
  const prose = body.replace(/```[\s\S]*?(```|$)/g, ' ').replace(/`[^`\n]*`/g, ' ');
  const names = [login, 'all', 'here'].map((n) => n.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')).join('|');
  return new RegExp(`(^|[^\\p{L}\\p{N}_.@-])@(${names})(?![\\p{L}\\p{N}_-]|\\.[\\p{L}\\p{N}])`, 'iu').test(prose);
}

/**
 * The rows of a conversation, oldest first.
 *   events     the timeline's events, in order
 *   viewerId, login
 *   newAfter   ISO time: the "New" rule goes before the first later message of someone else
 *   thread     the first message's id inside a thread: its replies belong to it, and a
 *              rule after the first counts them
 *   membership false hides who joined and left
 */
export function rows(events, { viewerId, login, newAfter = null, thread = null, membership = true } = {}) {
  const out = [];
  let previous = null;                                    // the last message row, if nothing came between
  let day = null;
  let marked = false;
  const after = newAfter ? Date.parse(newAfter) : NaN;
  for (const event of events) {
    const payload = event.event;
    const kind = payload?.kind;
    const posted = kind === 'messagePosted';
    // A thread's replies stay in the thread, unless one was also sent to the room.
    if (posted && !thread && payload.threadRootEventId && !payload.echoOfEventId) continue;
    if (!posted && (!SYSTEM[kind] || SILENT.has(kind) || (!membership && MEMBERSHIP.has(kind)))) continue;
    const at = new Date(event.createdAt);
    if (dayKey(at) !== day) {
      day = dayKey(at);
      out.push({ type: 'day', key: `day-${day}`, at });
      previous = null;
    }
    if (!marked && posted && event.actorId !== viewerId && at.getTime() > after) {
      marked = true;
      out.push({ type: 'new', key: 'new' });
      previous = null;
    }
    if (!posted) {
      out.push({ type: 'system', key: event.id, kind, actorId: event.actorId, at, event });
      previous = null;
      continue;
    }
    const deleted = !!payload.deletedAt || (payload.body == null && !payload.attachments?.length);
    const mention = !deleted && event.actorId !== viewerId && mentions(payload.body, login);
    const grouped = !!previous && !deleted && !mention && !payload.inReplyTo && !payload.echoOfEventId
      && previous.actorId === event.actorId && at - previous.at < GROUP_MINUTES * 60_000;
    const row = { type: 'message', key: event.id, actorId: event.actorId, at, event, deleted, mention, grouped };
    out.push(row);
    previous = deleted || payload.echoOfEventId ? null : row;
    if (thread && event.id === thread) {
      out.push({ type: 'replies', key: 'replies', count: payload.replyCount ?? 0 });
      previous = null;
    }
  }
  return out;
}

/** The newest message the server has, for marking as read. */
export function latestMessageId(events) {
  for (let i = events.length - 1; i >= 0; i -= 1) if (events[i].event?.kind === 'messagePosted') return events[i].id;
  return null;
}

/** A conversation's last time, as its list says it: the time today, else the day. */
export function listTime(date, now = new Date(), locale = appLocale()) {
  const key = dayKey(date);
  if (key === dayKey(now)) return timeLabel(date, locale);
  const [y, m, d] = dayKey(now).split('-').map(Number);
  if (key === new Date(Date.UTC(y, m - 1, d - 1)).toISOString().slice(0, 10)) return tr('Yesterday');
  return dateLabel(date, { day: '2-digit', month: '2-digit', year: '2-digit' }, locale);
}
