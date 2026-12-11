// Backups for Bulwark (konbi): each person's data to a server of their own choice, kept by
// Zerobyte, served by the stack's backup-service. The page is added only for who is given a key
// (everyone with a mail account). See SPEC.md.
import { getApi, setApi } from './lib/host.js';
import { CREDENTIAL } from './lib/backups.js';
import { BackupsPage } from './ui/backups-page.js';
import { withCredits } from './ui/credits.js';

export async function activate(api) {
  setApi(api);
  let mine = [];
  try { mine = await api.proxy.accounts(); } catch { mine = []; }
  if (!mine?.some((a) => a.credentialId === CREDENTIAL && a.connected)) return;
  await api.ui.setPages([{ id: 'backups', title: getApi().i18n.t('page.title'), icon: 'database', keepAlive: true, workspace: 'secu' }]);
}

export const slots = { 'settings-page': { component: withCredits(null) }, 'app-page': { component: BackupsPage } };
