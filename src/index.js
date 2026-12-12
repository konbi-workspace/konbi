// Weather for Bulwark (konbi): a city's weather, from Open-Meteo. Reached from the Home page
// only (the webmail keeps it out of the app bar). See README.md.
import { getApi, setApi } from './lib/host.js';
import { WeatherPage } from './ui/weather-page.js';

export async function activate(api) {
  setApi(api);
  await api.ui.setPages([{ id: 'weather', title: getApi().i18n.t('page.title'), icon: 'sun', keepAlive: true }]);
}

export const slots = { 'app-page': { component: WeatherPage } };
