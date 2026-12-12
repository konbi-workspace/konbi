// Backups for Bulwark (konbi): each person's data to a server of their own choice, kept by
// Zerobyte, served by the stack's backup-service. A panel of the webmail's Settings.
// See SPEC.md.
import { setApi } from './lib/host.js';
import { BackupsPage } from './ui/backups-page.js';
import { withCredits } from './ui/credits.js';

export async function activate(api) {
  setApi(api);
}

export const slots = { 'settings-page': { component: withCredits(BackupsPage) } };
