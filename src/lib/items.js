// What carries a tag, app by app, and how each thing is opened there.
import { eventsOf } from './events.js';
import { mailsOf } from './mail.js';
import { memosOf } from './memos.js';

/** A Drive path as a page path of Drive: a folder opens, a file is previewed. */
export const driveTarget = (item) => (item.dir ? '' : '~view/') + item.path.replace(/^\/+/, '');

/** An app that doesn't answer lists nothing; the others still do. */
export async function gather(api, service, tag) {
  const [files, mails, events, memos] = await Promise.all([
    service.items(tag.id).then((r) => r.items, () => []),
    mailsOf(api, tag).catch(() => []),
    eventsOf(api, tag).catch(() => []),
    memosOf(api, tag).catch(() => []),
  ]);
  return { files, mails, events, memos };
}

export const openFile = (api, f) => void api.ui.openAppPage('drive', 'files', driveTarget(f));
export const openMail = (api, m) => void api.ui.openEmail({ id: m.id, accountId: m.accountId });
export const openEvent = (api, e) => void api.ui.openCalendar({ view: 'day', date: e.start.slice(0, 10) });
export const openMemo = (api, m) => void api.ui.openAppPage('chat', 'memos', `tag/${m.tag}`);
