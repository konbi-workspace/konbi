// Chat for Bulwark (konbi). See SPEC.md.
import './lib/browser-storage.js';
import { createElement as h } from 'react';
import { callEvent, opened, startBackground } from './lib/background.js';
import { getApi, setApi } from './lib/host.js';
import { parsePath } from './lib/route.js';
import { ChatPage } from './ui/chat-page.js';
import { ProofPage } from './ui/proof-page.js';
import { ChatDesign } from './ui/design/chat-design.js';
import { SettingsPointer } from './ui/settings-pointer.js';

export async function activate(api) {
  setApi(api);
  await api.ui.setPages([{ id: 'chat', title: 'Chat', icon: 'message-circle' }]);
  startBackground(api);
}

export const hooks = {
  /** A press on one of Chat's pop-ups. */
  onNotificationClick: ({ tag } = {}) => opened(getApi(), tag),
  /** A call of Chat's changed in the webmail's bar. */
  onCallChange: (event) => callEvent(event),
};

/** The app; below it, the design reference (/apps/chat/design) and the M0 test page. */
function AppPage({ path }) {
  const { page } = parsePath(path);
  if (page === 'design') return h(ChatDesign);
  return page === 'proof' ? h(ProofPage) : h(ChatPage, { path });
}

export const slots = { 'app-page': { component: AppPage, fill: true }, 'settings-section': { component: SettingsPointer } };
