// VPN for Bulwark (konbi): a person's WireGuard devices, served by the stack's vpn-service.
// See SPEC.md.
import { setApi } from './lib/host.js';
import { VpnPage } from './ui/vpn-page.js';
import { withCredits } from './ui/credits.js';

export async function activate(api) {
  setApi(api);
}

// A panel of the webmail's Settings: no page of its own in the app bar.
export const slots = { 'settings-page': { component: withCredits(VpnPage) } };
