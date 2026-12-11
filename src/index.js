// Feed for Bulwark (konbi), once called News: each person's feeds and podcasts, sorted by the stack's news-service. The page sits
// on the rail's NEWS side and is added only for who is given a key. See SPEC.md.
import { getApi, setApi } from './lib/host.js';
import { CREDENTIAL } from './lib/news.js';
import { KEYS } from './lib/keys.js';
import { NewsPage } from './ui/news-page.js';
import { SettingsPage } from './ui/settings.js';

export async function activate(api) {
  setApi(api);
  let mine = [];
  try { mine = await api.proxy.accounts(); } catch { mine = []; }
  if (!mine?.some((a) => a.credentialId === CREDENTIAL && a.connected)) return;
  await api.ui.setPages([{ id: 'news', title: getApi().i18n.t('page.title'), icon: 'rss', keepAlive: true, workspace: 'news',
    // The page hears these itself; the app lists them in its keyboard shortcuts help.
    shortcuts: KEYS.map(([keys, what]) => ({ keys, label: getApi().i18n.t(`key.${what}`) })) }]);
}

// fill: the frame takes the whole content area; the app scrolls its own parts.
export const slots = { 'app-page': { component: NewsPage, fill: true }, 'settings-page': { component: SettingsPage } };
