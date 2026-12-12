// Feed for Bulwark (konbi), once called News: each person's feeds, sorted by the stack's news-service. The page sits
// on the rail's NEWS side and is added only for who is given a key. See SPEC.md.
import { getApi, setApi } from './lib/host.js';
import { CREDENTIAL, newsClient } from './lib/news.js';
import { KEYS } from './lib/keys.js';
import { NewsPage } from './ui/news-page.js';
import { SettingsPage } from './ui/settings.js';

/** The webmail's Home page: the unread stories at the head of one's feed. */
async function showHome(api) {
  if (!api.ui.setHomeWidget) return;                    // a webmail without Home
  const found = await newsClient(api).news(null, true);
  const rows = [...(found.top ?? []), ...(found.items ?? [])].filter((s) => !s.read).slice(0, 5)
    .map((s) => ({ title: s.title, subtitle: s.source }));
  await api.ui.setHomeWidget({ pageId: 'news', title: api.i18n.t('page.title'), icon: 'rss', rows, empty: api.i18n.t('home.empty') });
}

export const hooks = { onHomeShown: () => (mine ? showHome(getApi()).catch(() => {}) : undefined) };

let mine = false;                                       // whether this person has Feed

export async function activate(api) {
  setApi(api);
  let accounts = [];
  try { accounts = await api.proxy.accounts(); } catch { accounts = []; }
  if (!accounts?.some((a) => a.credentialId === CREDENTIAL && a.connected)) return;
  mine = true;
  await api.ui.setPages([{ id: 'news', title: getApi().i18n.t('page.title'), icon: 'rss', keepAlive: true, workspace: 'news',
    // The page hears these itself; the app lists them in its keyboard shortcuts help.
    shortcuts: KEYS.map(([keys, what]) => ({ keys, label: getApi().i18n.t(`key.${what}`) })) }]);
  void showHome(api).catch(() => {});
}

// fill: the frame takes the whole content area; the app scrolls its own parts.
export const slots = { 'app-page': { component: NewsPage, fill: true }, 'settings-page': { component: SettingsPage } };
