// Podcasts for Bulwark (konbi): shows followed from the stack's news-service, opened from Home.
// The page is added only for who is given a key. See SPEC.md.
import { setApi } from './lib/host.js';
import { CREDENTIAL } from './lib/client.js';
import { PodcastsPage } from './ui/page.js';

export async function activate(api) {
  setApi(api);
  let mine = [];
  try { mine = await api.proxy.accounts(); } catch { mine = []; }
  if (!mine?.some((a) => a.credentialId === CREDENTIAL && a.connected)) return;
  // keepAlive: the sound goes on in the webmail's other apps.
  await api.ui.setPages([{ id: 'podcasts', title: api.i18n.t('page.title'), icon: 'headphones', keepAlive: true, homeOnly: true }]);
}

export const slots = { 'app-page': { component: PodcastsPage, fill: true } };
