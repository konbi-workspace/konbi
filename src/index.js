// Vault for Bulwark (konbi): passwords inside Bulwark, encrypted in the browser, stored by
// Vaultwarden. See SPEC.md.
import { getApi, setApi } from './lib/host.js';
import { VaultPage } from './ui/vault-page.js';
import { SettingsSection } from './ui/settings-section.js';
import { withCredits } from './ui/credits.js';

export async function activate(api) {
  setApi(api);
  await api.ui.setPages([{ id: 'vault', title: getApi().i18n.t('page.title'), icon: 'lock', keepAlive: true, workspace: 'secu' }]);
}

export const slots = { 'app-page': { component: VaultPage, fill: true }, 'settings-section': { component: withCredits(SettingsSection) } };

if (typeof document !== 'undefined' && !document.getElementById('konbi-vault-fonts')) {
  const style = document.createElement('style');
  style.id = 'konbi-vault-fonts';
  style.textContent = 'button,input,select,textarea{font-family:inherit;letter-spacing:inherit}';
  (document.head || document.documentElement).appendChild(style);
}
