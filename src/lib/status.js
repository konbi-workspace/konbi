// One's presence and custom status (Chatto's feature records 011 and 022).
import { createPresenceTracker } from '@chatto/client/server/presenceTracking';
import { PresencePreferences } from '@chatto/client/server/presencePreference';
import { getCustomStatusTemplate } from '@chatto/client/util/customStatusTemplates';
import { tr } from './i18n.js';

/** Chatto's presence choices. Only choosing one changes it. */
export const PRESENCE = [
  { status: 1, dot: 'online', label: tr('Online') },
  { status: 2, dot: 'away', label: tr('Away') },
  { status: 3, dot: 'busy', label: tr('Do not disturb') },
  { status: 4, dot: 'offline', label: tr('Look offline') },
];
export const DO_NOT_DISTURB = 3;
export const presenceOf = (status) => PRESENCE.find((p) => p.status === status);

/**
 * Keeps the person present and their choice at hand: a heartbeat every 30 seconds,
 * which never changes the choice. `api`: the library's presence API.
 */
export function trackPresence(api, userId = 'me', serverId = 'konbi') {
  const preferences = new PresencePreferences();
  const scope = { serverId, userId };
  const tracker = createPresenceTracker(preferences, () => [{ ...scope, ...api }]);
  tracker.sync();
  return {
    preference: preferences.get(scope),                   // reactive: ready, status
    choose: (status) => tracker.select(scope, status),
    /** Another device chose: read it again. */
    refresh: () => tracker.refresh(scope),
    stop: () => tracker.stop(),
  };
}

export const TEMPLATE_NAMES = { out_for_lunch: tr('Out for lunch'), vacation: tr('On vacation'), sick: tr('Out sick') };

/** A user's custom status as shown: { emoji, text, expiresAt: Date|null }, or null. */
export function customStatus(user, now = Date.now()) {
  const status = user?.customStatus;
  if (!status?.emoji && !status?.text) return null;
  const raw = status.expiresAt;
  const expiresAt = raw ? (typeof raw.toDate === 'function' ? raw.toDate() : new Date(raw)) : null;
  if (expiresAt && expiresAt.getTime() <= now) return null;
  const template = getCustomStatusTemplate(status);
  return { emoji: status.emoji, text: template ? TEMPLATE_NAMES[template.id] ?? status.text : status.text, expiresAt };
}

export const CLEAR_AFTER = [
  { value: 'never', label: tr('Don’t clear') }, { value: '30m', label: tr('In 30 minutes') }, { value: '1h', label: tr('In 1 hour') },
  { value: '4h', label: tr('In 4 hours') }, { value: 'today', label: tr('Tonight') }, { value: 'week', label: tr('At the end of the week') },
  { value: 'custom', label: tr('At a time I choose') },
];
const MINUTES = { '30m': 30, '1h': 60, '4h': 240 };

/** When a status is cleared: a Date, null for never. `custom` is a datetime-local value. */
export function expiryFor(choice, custom, now = new Date()) {
  if (MINUTES[choice]) return new Date(now.getTime() + MINUTES[choice] * 60_000);
  if (choice === 'today') return new Date(now.getFullYear(), now.getMonth(), now.getDate(), 23, 59, 59);
  // Sunday ends the week.
  if (choice === 'week') return new Date(now.getFullYear(), now.getMonth(), now.getDate() + ((7 - now.getDay()) % 7), 23, 59, 59);
  if (choice === 'custom') { const date = new Date(custom); return Number.isNaN(date.getTime()) ? null : date; }
  return null;
}
