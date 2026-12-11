// Chat's pages in the app bar: the conversations, with their count (meetings are a tab of
// that page), and the memos where the server has them.
import { tr } from './i18n.js';
import { hasMemos } from './memos.js';

// Each of the plugin's frames sets the pages (the background one and the page's), so the
// list is worked out afresh every time rather than remembered.
let badge = 0;
const set = async (api) => {
  const memos = await hasMemos(api);
  await api.ui.setPages([
    { id: 'chat', title: tr('Chats'), icon: 'message-circle', workspace: 'talk', ...(badge > 0 ? { badge } : {}) },
    ...(memos ? [{ id: 'memos', title: tr('Memos'), icon: 'edit', workspace: 'talk' }] : []),
  ]);
};

export function setBadge(api, count) {
  badge = Math.min(99999, count);
  return set(api);
}
export const showPages = (api) => set(api);
