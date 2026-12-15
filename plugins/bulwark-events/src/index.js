// Events for Bulwark (konbi): public events near a city and the week's films, inside Calendar. See README.md.
import { getApi, setApi } from './lib/host.js';
import { EventsPage } from './ui/events-page.js';

export async function activate(api) {
  setApi(api);
  // A page of the calendar (like Weather), with its own tile on Home (webmail konbi110).
  await api.ui.setPages([{ id: 'events', title: getApi().i18n.t('page.title'), icon: 'ticket', calendar: true }]);
}

export const slots = { 'app-page': { component: EventsPage } };
