// Chat for Bulwark (konbi). See SPEC.md.
import './lib/browser-storage.js';
import { createElement as h } from 'react';
import { setApi } from './lib/host.js';
import { parsePath } from './lib/route.js';
import { ChatPage } from './ui/chat-page.js';
import { ProofPage } from './ui/proof-page.js';
import { ChatDesign } from './ui/design/chat-design.js';

export async function activate(api) {
  setApi(api);
  await api.ui.setPages([{ id: 'chat', title: 'Chat', icon: 'message-circle' }]);
}

/** The app; below it, the design reference (/apps/chat/design) and the M0 test page. */
function AppPage({ path }) {
  const { page } = parsePath(path);
  if (page === 'design') return h(ChatDesign);
  return page === 'proof' ? h(ProofPage) : h(ChatPage, { path });
}

export const slots = { 'app-page': { component: AppPage, fill: true } };
