// Chat's pages on TALK's side of the rail: the conversations, with their count, and the
// meetings where the server has them.
import { tr } from './i18n.js';
import { meetingServer } from './meetings.js';

// Each of the plugin's frames sets the pages (the background one and the page's), so the
// list is worked out afresh every time rather than remembered.
let badge = 0;
const set = async (api) => {
  const meetings = !!(await meetingServer(api));
  await api.ui.setPages([
    { id: 'chat', title: tr('Chats'), icon: 'message-circle', workspace: 'talk', ...(badge > 0 ? { badge } : {}) },
    ...(meetings ? [{ id: 'meetings', title: tr('Meetings'), icon: 'video', workspace: 'talk' }] : []),
  ]);
};

export function setBadge(api, count) {
  badge = Math.min(99999, count);
  return set(api);
}
export const showPages = (api) => set(api);
