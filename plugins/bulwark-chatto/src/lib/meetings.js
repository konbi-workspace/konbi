// Meetings (Jitsi) beside Chat: chat-service says where they are and signs the
// person's way in, and the webmail shows them in its own window (`ui.openMeeting`,
// konbi's fork). Without either, there is no button.
import { proxyRequest } from './proxy.js';
import { appLocale, tr } from './i18n.js';

const SERVICE = 'tickets';
const RECENT = 3600e3;

async function ask(api, request) {
  const origin = (await api.proxy.accounts()).find((a) => a.credentialId === SERVICE && a.connected)?.origin;
  if (!origin) throw new Error('no-access');
  const res = await proxyRequest(api, SERVICE, `${origin}/meet`, { method: 'POST', body: JSON.stringify(request), headers: { 'Content-Type': 'application/json' } });
  if (!res || res.proxyError || res.status !== 200) throw new Error(res?.proxyError || `meet: HTTP ${res?.status}`);
  return JSON.parse(res.body);
}

let known = null;
/** The meeting server's address, '' without meetings. Asked once; again after a failure. */
export function meetingServer(api) {
  if (typeof api.ui.openMeeting !== 'function') return Promise.resolve('');
  known ??= ask(api, { about: true }).then((a) => a.url || '').catch(() => { known = null; return ''; });
  return known;
}
export const forgetMeetingServer = () => { known = null; };

/** The meeting a link is for, by name; null for any other address. */
export function meetingName(href, base) {
  if (!base || !href.startsWith(`${base}/`)) return null;
  return /^([a-z0-9-]{1,64})\/?(?:[?#].*)?$/.exec(href.slice(base.length + 1))?.[1] ?? null;
}

/**
 * Opens a meeting in the webmail. `request`: {room, name} for a chat room's own,
 * {name} for one named in a link, {} for a new one. Answers its address for others.
 */
export async function openMeeting(api, request, title = tr('Meeting')) {
  const { url, invite } = await ask(api, { ...request, title });
  // Jitsi takes its language from the address only.
  const lang = appLocale()?.split('-')[0];
  // Opened from Chat's page, the meeting covers the conversation only: the list (340 px) stays.
  await api.ui.openMeeting({ beside: { page: 'chat', width: 340 }, url: lang ? `${url}${url.includes('?') ? '&' : '?'}lang=${lang}` : url, invite, title, labels: { copy: tr('Copy link'), copied: tr('Copied'), minimize: tr('Minimize'), expand: tr('Expand'), leave: tr('Leave') } });
  return invite;
}

/** A meeting to send to others, without joining it. Answers its address. */
export const newMeetingLink = async (api, title = tr('Meeting')) => (await ask(api, { link: true, title })).invite;

/** The person's last meetings, newest first: [{ room, title, at (seconds), invite }]. */
export const recentMeetings = async (api) => (await ask(api, { history: true })).meetings ?? [];

/** Takes one off that list; its link goes on working. Answers the list. */
export const forgetMeeting = async (api, room) => (await ask(api, { forget: room })).meetings ?? [];

/** What is typed to join: a meeting's address, or a name for one. Null for nothing usable. */
export function requestFor(typed, base) {
  const text = String(typed ?? '').trim();
  if (/^https?:\/\//i.test(text)) {
    const name = meetingName(text, base);
    return name ? { name } : null;
  }
  return text ? { name: text } : null;
}

/** A link in a message: a meeting's opens here, as the person; any other as usual. */
export async function followLink(api, href) {
  const name = meetingName(href, await meetingServer(api));
  if (name) {
    try { await openMeeting(api, { name }); return; } catch { /* as any link: they join as a guest */ }
  }
  await api.ui.openExternalUrl(href);
}

/** Whether the room was told of this meeting lately, from its timeline. */
export const announced = (events, invite, now = Date.now()) => events.some((e) => e.event?.body?.includes(invite) && now - new Date(e.createdAt).getTime() < RECENT);
