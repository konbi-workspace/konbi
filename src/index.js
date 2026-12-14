// Weather for Bulwark (konbi): a city's weather, from Open-Meteo, inside Calendar. See README.md.
import { KEY, refreshCalendar } from './lib/calendar.js';
import { getApi, setApi } from './lib/host.js';
import { WeatherPage } from './ui/weather-page.js';

export async function activate(api) {
  setApi(api);
  await api.ui.setPages([{ id: 'weather', title: getApi().i18n.t('page.title'), icon: 'sun', keepAlive: true, calendar: true }]);
  // The calendar's days and the bell's place, without the Weather page being opened.
  void refreshCalendar(getApi());
  setInterval(() => void refreshCalendar(getApi()), 30 * 60 * 1000);
  // The city arrived from the account (just signed in, or chosen on another device).
  api.storage.onChange?.((keys) => { if (keys.includes(KEY)) void refreshCalendar(getApi()); });
}

export const slots = { 'app-page': { component: WeatherPage } };
