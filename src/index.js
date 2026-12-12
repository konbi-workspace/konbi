// Backups for Bulwark (konbi): each person's data to a server of their own choice, kept by
// Zerobyte, served by the stack's backup-service. A panel of the webmail's Settings.
// See SPEC.md.
import { getApi, setApi } from './lib/host.js';
import { backupsClient } from './lib/backups.js';
import { dateTime } from './lib/format.js';
import { BackupsPage } from './ui/backups-page.js';
import { withCredits } from './ui/credits.js';

/** The webmail's Home page: how one's own backup went. */
async function showHome(api) {
  if (!api.ui.setHomeWidget) return;                    // a webmail without Home
  const data = await backupsClient(api).overview();
  const t = api.i18n.t;
  const locale = api.i18n.getLocale?.() || api.i18n.locale || undefined;
  const state = data.running ? t('status.running') : data.lastAt
    ? t(`status.${data.status === 'success' ? 'ok' : data.status === 'warning' ? 'warning' : 'error'}`, { date: dateTime(data.lastAt, locale) })
    : t('status.never');
  const rows = data.destination ? [{ title: state, subtitle: data.destination.where }] : [];
  // No page of its own: a row opens the panel in Settings.
  await api.ui.setHomeWidget({ title: t('home.title'), icon: 'archive', rows, empty: t('home.none') });
}

export async function activate(api) {
  setApi(api);
  void showHome(api).catch(() => {});
}

export const hooks = { onHomeShown: () => showHome(getApi()).catch(() => {}) };

export const slots = { 'settings-page': { component: withCredits(BackupsPage) } };
