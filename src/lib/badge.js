// The number on Feed's icon in the bar: the stories left to read, as Mail counts its unread.
// Set from two frames (the background one, and the page as one reads), so nothing is remembered.
import { KEYS } from './keys.js';

export const EVERY = 5 * 60 * 1000;

/** What api.ui.setPages is given: the whole entry each time. */
export const feedPage = (api, badge = 0) => ({
  id: 'news', title: api.i18n.t('page.title'), icon: 'rss', keepAlive: true, workspace: 'news', badge,
  // The page hears these itself; the app lists them in its keyboard shortcuts help.
  shortcuts: KEYS.map(([keys, what]) => ({ keys, label: api.i18n.t(`key.${what}`) })),
});

export async function showCount(api, count) {
  if (!Number.isInteger(count) || count < 0) return;
  await api.ui.setPages([feedPage(api, Math.min(count, 99999))]);
}

/** One look at the server. A server still preparing keeps what is shown. */
export async function refreshCount(api, client) {
  try {
    const said = await client.count();
    if (said?.ready) await showCount(api, said.total);
  } catch { /* the next look */ }
}
