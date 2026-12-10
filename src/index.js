// Backups for Bulwark (konbi): the server's backups, kept by Zerobyte, served by the stack's
// backup-service. For administrators only: the page is added only for who is given a key.
// See SPEC.md.
import { getApi, setApi } from './lib/host.js';
import { CREDENTIAL } from './lib/backups.js';
import { BackupsPage } from './ui/backups-page.js';

export async function activate(api) {
  setApi(api);
  let mine = [];
  try { mine = await api.proxy.accounts(); } catch { mine = []; }
  if (!mine?.some((a) => a.credentialId === CREDENTIAL && a.connected)) return;
  await api.ui.setPages([{ id: 'backups', title: getApi().i18n.t('page.title'), icon: 'database', keepAlive: true, workspace: 'secu' }]);
}

export const slots = { 'app-page': { component: BackupsPage } };
