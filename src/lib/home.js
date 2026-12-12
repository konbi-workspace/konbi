// The webmail's Home page (konbi): what changed last at the top of one's Drive.
import { createClient } from './client.js';
import { getConnection } from './connection.js';
import { PAGE_ID, pagePath } from './routes.js';

export async function showHome(api) {
  if (!api.ui.setHomeWidget) return;                    // a webmail without Home
  const connection = await getConnection(api);
  if (!connection) return;
  const entries = await createClient(api, connection.origin).list('/', { fresh: true });
  const locale = api.i18n.getLocale?.() || api.i18n.locale || undefined;
  const day = new Intl.DateTimeFormat(locale, { dateStyle: 'medium' });
  const rows = [...entries].sort((a, b) => b.modified - a.modified).slice(0, 5)
    .map((e) => ({ title: e.name, subtitle: e.modified ? day.format(e.modified) : undefined, path: pagePath(e.path) }));
  await api.ui.setHomeWidget({ pageId: PAGE_ID, title: api.i18n.t('page.title'), icon: 'cloud', rows, empty: api.i18n.t('home.empty') });
}
