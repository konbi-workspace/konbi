// Events for Bulwark (konbi): public events near a city (concerts, shows, exhibitions, food, markets). See README.md.
import { getApi, setApi } from './lib/host.js';
import { EventsPage } from './ui/events-page.js';

export async function activate(api) {
  setApi(api);
  // No calendar flag, no rail pin: an app of the Home page.
  await api.ui.setPages([{ id: 'events', title: getApi().i18n.t('page.title'), icon: 'ticket' }]);
}

export const slots = { 'app-page': { component: EventsPage } };
