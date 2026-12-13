// Feed for Bulwark (konbi), once called News: each person's feeds, sorted by the stack's news-service. The page sits
// on the rail's NEWS side and is added only for who is given a key. See SPEC.md.
import { EVERY, feedPage, refreshCount } from './lib/badge.js';
import { EVERY as SKY_EVERY, refreshCalendar } from './lib/calendar.js';
import { getApi, setApi } from './lib/host.js';
import { CREDENTIAL, newsClient } from './lib/news.js';
import { NewsPage } from './ui/news-page.js';
import { SettingsPage } from './ui/settings.js';

export async function activate(api) {
  setApi(api);
  let mine = [];
  try { mine = await api.proxy.accounts(); } catch { mine = []; }
  if (!mine?.some((a) => a.credentialId === CREDENTIAL && a.connected)) return;
  await api.ui.setPages([feedPage(getApi())]);
  // The number left to read on the icon, without the page being opened.
  const client = newsClient(api);
  void refreshCount(getApi(), client);
  setInterval(() => void refreshCount(getApi(), client), EVERY);
  // The weather on the calendar's days and on Feed's button, without the view being opened.
  void refreshCalendar(getApi());
  setInterval(() => void refreshCalendar(getApi()), SKY_EVERY);
}

// fill: the frame takes the whole content area; the app scrolls its own parts.
export const slots = { 'app-page': { component: NewsPage, fill: true }, 'settings-page': { component: SettingsPage } };
