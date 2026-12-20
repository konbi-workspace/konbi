// What carries a tag, app by app, and how each thing is opened there.
import { chatsOf } from './chat.js';
import { eventsOf } from './events.js';
import { photosOf } from './photos.js';
import { mailsOf } from './mail.js';
import { memosOf } from './memos.js';
import { articlePath, articlesOf } from './news.js';

/** A Drive path as a page path of Drive: a folder opens, a file is previewed. */
export const driveTarget = (item) => (item.dir ? '' : '~view/') + item.path.replace(/^\/+/, '');

/** An app that doesn't answer lists nothing; the others still do. */
export async function gather(api, service, tag) {
  // A tag that is Feed's alone has nothing elsewhere.
  if (tag.feed) return { files: [], mails: [], events: [], memos: [], chats: [], photos: [], articles: await articlesOf(api, tag).catch(() => []) };
  const [files, mails, events, memos, chats, photos, articles] = await Promise.all([
    service.items(tag.id).then((r) => r.items, () => []),
    mailsOf(api, tag).catch(() => []),
    eventsOf(api, tag).catch(() => []),
    memosOf(api, tag).catch(() => []),
    chatsOf(api, tag).catch(() => []),
    photosOf(api, tag).catch(() => []),
    articlesOf(api, tag).catch(() => []),
  ]);
  return { files, mails, events, memos, chats, photos, articles };
}

export const openArticle = (api, a) => void api.ui.openAppPage('news', 'news', articlePath(a));
export const openFile = (api, f) => void api.ui.openAppPage('drive', 'files', driveTarget(f));
export const openMail = (api, m) => void api.ui.openEmail({ id: m.id, accountId: m.accountId });
export const openEvent = (api, e) => void api.ui.openCalendar({ view: 'day', date: e.start.slice(0, 10) });
export const openMemo = (api, m) => void api.ui.openAppPage('chat', 'memos', `tag/${m.tag}`);
export const openChat = (api, c) => void api.ui.openAppPage('chat', 'chat', c.path);
export const openPhotos = (api, p) => void api.ui.openAppPage('photos', 'photos', `tags/${p.tagId}`);
