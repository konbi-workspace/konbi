// Chat for Bulwark (konbi): milestone M0 proof. See SPEC.md.
import './lib/browser-storage.js';
import { createElement } from 'react';
import { setApi } from './lib/host.js';
import { ProofPage } from './ui/proof-page.js';
import { ChatDesign } from './ui/design/chat-design.js';

export async function activate(api) {
  setApi(api);
  await api.ui.setPages([{ id: 'chat', title: 'Chat (proof)', icon: 'message-circle' }, { id: 'design', title: 'Chat design', icon: 'messages' }]);
}

/** The test page, or the proposed screen on made-up content. */
function AppPage(props) { return createElement(props.pageId === 'design' ? ChatDesign : ProofPage, props); }

export const slots = { 'app-page': { component: AppPage, fill: true } };
