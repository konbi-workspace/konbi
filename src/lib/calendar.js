// The week's weather on the calendar's days: under each day's name (api.ui.setDayLabels),
// for the city kept by Feed's Weather view; and today's on Feed's own button.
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

export const EVERY = 30 * 60 * 1000;
let shown = null;                                        // today's, for this frame's menu
const listeners = new Set();
export const today = () => shown;
export const onToday = (fn) => { listeners.add(fn); return () => listeners.delete(fn); };

/** Today's sky and the temperature now: on a phone in place of Feed's icon, and where the webmail's
 * bell sits when nothing is unread. */
export function bellGlyph(city, { now, days }, word) {
  const today = days[0] ?? now;
  return { icon: today.icon, text: degrees(now.temperature), title: `${city.name}: ${word(today.word)}, ${degrees(now.temperature)}`, page: 'news' };
}

export async function showOnCalendar(api, city, weather) {
  const word = (w) => api.i18n.t(`weather.sky.${w}`);
  await api.ui.setDayLabels(dayLabels(city, weather.days, word));
  shown = bellGlyph(city, weather, word);
  for (const fn of listeners) fn(shown);
  await api.ui.setIdleGlyph?.(shown);                                // an older webmail has none
}

/** The kept city's days, asked now. Without a city, or when the service fails: nothing changes. */
export async function refreshCalendar(api) {
  try {
    const city = await api.storage.get(KEY);
    if (city) await showOnCalendar(api, city, await forecast(api, city));
  } catch { /* the next round tries again */ }
}
