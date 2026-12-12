// The week's weather on the calendar's days: under each day's name (api.ui.setDayLabels),
// for the city kept by the Weather page.
import { degrees, forecast } from './weather.js';

export const KEY = 'city';
const SIGN = { sun: '☀️', cloud: '☁️', mist: '🌫️', 'cloud-rain': '🌧️', snowflake: '❄️', 'cloud-storm': '⛈️' };

export function dayLabels(city, days, word) {
  return days.map((d) => ({
    date: d.date,
    text: `${SIGN[d.icon] ?? ''} ${degrees(d.max)} / ${degrees(d.min)}`.trim(),
    title: `${city.name}: ${word(d.word)}, ${degrees(d.max)} / ${degrees(d.min)}`.slice(0, 120),
  }));
}

export async function showOnCalendar(api, city, days) {
  await api.ui.setDayLabels(dayLabels(city, days, (w) => api.i18n.t(`sky.${w}`)));
}

/** The kept city's days, asked now. Without a city, or when the service fails: nothing changes. */
export async function refreshCalendar(api) {
  try {
    const city = await api.storage.get(KEY);
    if (city) await showOnCalendar(api, city, (await forecast(api, city)).days);
  } catch { /* the next round tries again */ }
}
