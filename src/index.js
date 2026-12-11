// VPN for Bulwark (konbi): a person's WireGuard devices, served by the stack's vpn-service.
// See SPEC.md.
import { getApi, setApi } from './lib/host.js';
import { VpnPage } from './ui/vpn-page.js';
import { withCredits } from './ui/credits.js';

export async function activate(api) {
  setApi(api);
  await api.ui.setPages([{ id: 'vpn', title: getApi().i18n.t('page.title'), icon: 'world', keepAlive: true, workspace: 'secu' }]);
}

export const slots = { 'settings-page': { component: withCredits(null) }, 'app-page': { component: VpnPage } };
