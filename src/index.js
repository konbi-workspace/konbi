// Chat for Bulwark (konbi): milestone M0 proof. See SPEC.md.
import './lib/browser-storage.js';
import { setApi } from './lib/host.js';
import { ProofPage } from './ui/proof-page.js';

export async function activate(api) {
  setApi(api);
  await api.ui.setPages([{ id: 'chat', title: 'Chat (proof)', icon: 'message-circle' }]);
}

export const slots = { 'app-page': { component: ProofPage, fill: true } };
