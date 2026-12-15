// What runs while the webmail is open, on any of its pages (SPEC 7): the person is
// present in Chat, the app bar counts what needs attention, the account menu holds their
// status, and a new notification pops up unless they chose "Do not disturb". No live
// connection: it reads every few seconds.
import { setBadge } from './pages.js';
import { createNotificationAPI, groupNotificationOccurrences } from '@chatto/client/api/notifications';
import { createPresenceAPI } from '@chatto/client/api/presence';
import { deleteCustomStatus, setCustomStatus } from '@chatto/client/api/userStatus';
import { getCurrentUserViaConnect } from '@chatto/client/api/viewer';
import { createVoiceCallAPI } from '@chatto/client/api/voiceCalls';
import { callChanged } from './calls.js';
import { important, summary, targetPath } from './notify.js';
import { createStatusMenu } from './status-menu.js';
import { createNowPlaying } from './now-playing.js';
import { DO_NOT_DISTURB, trackPresence } from './status.js';
import { connectChat } from './transport.js';
import { tr } from './i18n.js';

export const POLL_MS = 15_000;
export const SETTLE_MS = 3000;                            // time for an open conversation to read it
export const MAX_POPUPS = 3;
export const MAX_BODY = 300;                                // the webmail's limit for a pop-up's text
const MOST_SKIPPED = 20;                                  // after failures: five minutes at most
export { setBadge };

const TAG = /^[A-Za-z0-9._:-]{1,64}$/;


/**
 * One reading of the notifications after another.
 *   list()    the newest page of notifications
 *   badge(n)  shows how many important ones are unread
 *   show({ title, body, tag, path })
 *   read(roomId, eventId)   a message's text, '' where it can't be read
 *   quiet()   true while nothing may pop up
 * What was there at the first reading never pops up.
 */
export function createWatcher({ list, badge, show, quiet, read = async () => '', pause = () => new Promise((r) => setTimeout(r, SETTLE_MS)) }) {
  let since = null;
  let made = 0;
  const news = (page, after) => page.occurrences.filter((o) => o.unread && important(o) && o.createdAt > after);
  return async function poll() {
    let page = await list();
    // Said every time: Chat's page sets the count too, and may have since.
    await badge(page.importantUnreadCount);
    const newest = page.occurrences.reduce((top, o) => (o.createdAt > top ? o.createdAt : top), '');
    if (since === null) { since = newest; return; }
    const after = since;
    if (newest > since) since = newest;
    if (!news(page, after).length || quiet()) return;
    await pause();
    page = await list();
    await badge(page.importantUnreadCount);
    if (quiet()) return;
    const groups = groupNotificationOccurrences(news(page, after).filter((o) => o.createdAt <= since));
    for (const group of groups.slice(0, MAX_POPUPS)) {
      const target = group.openTarget;
      made += 1;
      const id = `chat-${target.id}`;
      // What was written, after the conversation's name.
      const said = target.room?.id && target.eventId ? String(await read(target.room.id, target.eventId).catch(() => '') || '').replace(/\s+/g, ' ').trim() : '';
      const full = [target.room?.name ? `#${target.room.name}` : '', said].filter(Boolean).join(' · ');
      await show({ title: summary(group.occurrences), body: full.length > MAX_BODY ? `${full.slice(0, MAX_BODY - 1)}…` : full, tag: TAG.test(id) ? id : `chat-n${made}`, path: targetPath(target) });
    }
    if (groups.length > MAX_POPUPS) await show({ title: tr('{0} more in Chat', groups.length - MAX_POPUPS), body: '', tag: 'chat-more', path: 'notifications' });
  };
}

/** Runs `work` now and every `ms`; after failures less and less often. */
export function repeat(work, ms = POLL_MS, timers = globalThis) {
  let busy = false;
  let failures = 0;
  let skip = 0;
  const tick = async () => {
    if (busy) return;
    if (skip > 0) { skip -= 1; return; }
    busy = true;
    try { await work(); failures = 0; } catch { failures += 1; skip = Math.min(MOST_SKIPPED, 2 ** failures - 1); } finally { busy = false; }
  };
  const timer = timers.setInterval(() => void tick(), ms);
  void tick();
  return () => timers.clearInterval(timer);
}

const targets = new Map();                                // a pop-up's tag -> where it leads

let voice = null;                                         // Chatto's calls, once started

/** The webmail's word on a call of Chat's (api.calls): Chatto hears when one ends. */
export const callEvent = (event) => (voice ? callChanged(voice, event) : Promise.resolve());

let statusMenu = null;                                    // the account menu's, once started
let playing = null;                                       // the song as a status, once started

/** What another app plays (Drive), or null: shown as one's status. */
export const nowPlaying = (title) => (playing ? playing(title) : Promise.resolve());

/** A press on one of Chat's entries in the account menu. */
export const accountPressed = (id) => (statusMenu ? statusMenu.press(id) : Promise.resolve());

export function opened(api, tag) {
  return api.ui.openPage('chat', targets.get(tag) ?? 'notifications');
}

/** Starts once the person has Chat; asks again later if not. Returns a way to stop. */
export function startBackground(api, { scope = globalThis, retryMs = 5 * 60_000 } = {}) {
  let stop = null;
  let again = null;
  const start = async () => {
    // As in the page (lib/session.js): the library's requests go through the proxy.
    const { config, restore } = await connectChat(api, scope);
    // Reading first: someone Chat refuses is never reported present.
    const notifications = createNotificationAPI(config);
    try { await notifications.listNotificationOccurrences(1); } catch (error) { restore(); throw error; }
    voice = createVoiceCallAPI(config);
    const presence = trackPresence(createPresenceAPI(config), 'background');
    const status = createStatusMenu({
      presence,
      read: () => getCurrentUserViaConnect(config),
      clear: () => deleteCustomStatus(config),
      // A webmail without the account menu's entries (before konbi18) shows none.
      show: (menu) => api.ui.setAccountMenu?.(menu),
      edit: () => api.ui.openDialog({ title: tr('Your status'), slot: 'plugin-dialog', width: 420 }),
      failed: (text) => api.toast.error(text),
    });
    statusMenu = status;
    const song = createNowPlaying({
      read: async () => (await getCurrentUserViaConnect(config))?.customStatus,
      set: (next) => setCustomStatus(config, next),
      clear: () => deleteCustomStatus(config),
    });
    playing = async (title) => { await song(title); await status.refresh(); };
    const watcher = createWatcher({
      list: () => notifications.listNotificationOccurrences(50),
      // As the library's other calls: through the proxy, which adds the person's key.
      read: async (roomId, eventId) => {
        const res = await scope.fetch(`${config.baseUrl.replace(/\/+$/, '')}/chatto.api.v1.MessageService/GetMessage`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ roomId, eventId }) });
        return res.ok ? (await res.json()).message?.body : '';
      },
      badge: (n) => setBadge(api, n),
      // Until the choice is known, nothing pops up.
      quiet: () => !presence.preference.ready || presence.preference.status === DO_NOT_DISTURB,
      show: ({ path, ...popup }) => {
        if (path) targets.set(popup.tag, path);
        return api.notifications.show(popup).catch(() => {});
      },
    });
    const halt = repeat(async () => { await Promise.all([watcher(), status.refresh()]); });
    stop = () => { halt(); status.stop(); statusMenu = null; playing = null; presence.stop(); voice = null; restore(); };
  };
  const attempt = () => start().catch(() => { again = setTimeout(attempt, retryMs); });
  void attempt();
  return () => { clearTimeout(again); stop?.(); };
}
