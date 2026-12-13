// Open-Meteo: a city by its name, then its weather now and for seven days.
const PLACES = 'https://geocoding-api.open-meteo.com/v1/search';
const FORECAST = 'https://api.open-meteo.com/v1/forecast';

/** WMO weather codes, as the sky words and icons of this page. */
export function sky(code) {
  if (code === 0 || code === 1) return { word: 'clear', icon: 'sun' };
  if (code === 45 || code === 48) return { word: 'fog', icon: 'mist' };
  if (code >= 51 && code <= 57) return { word: 'drizzle', icon: 'cloud-rain' };
  if ((code >= 61 && code <= 67) || (code >= 80 && code <= 82)) return { word: 'rain', icon: 'cloud-rain' };
  if ((code >= 71 && code <= 77) || code === 85 || code === 86) return { word: 'snow', icon: 'snowflake' };
  if (code >= 95) return { word: 'storm', icon: 'cloud-storm' };
  return { word: 'cloudy', icon: 'cloud' };
}

export const degrees = (value) => (Number.isFinite(value) ? `${Math.round(value)}°` : '–');

async function json(api, url, params) {
  const res = await api.http.fetch(`${url}?${new URLSearchParams(params)}`);
  if (!res.ok) throw new Error(`weather: ${res.status}`);
  return JSON.parse(res.bodyText);
}

export async function findCity(api, name, language) {
  const found = (await json(api, PLACES, { name, count: '1', language })).results?.[0];
  return found ? { name: found.name, region: [found.admin1, found.country].filter(Boolean).join(', '), latitude: found.latitude, longitude: found.longitude } : null;
}

export async function forecast(api, city) {
  const data = await json(api, FORECAST, {
    latitude: String(city.latitude), longitude: String(city.longitude), timezone: 'auto', forecast_days: '7',
    current: 'temperature_2m,apparent_temperature,weather_code,wind_speed_10m,relative_humidity_2m,is_day',
    daily: 'weather_code,temperature_2m_max,temperature_2m_min,precipitation_probability_max',
    hourly: 'temperature_2m,precipitation_probability',
  });
  const now = data.current;
  return {
    now: { temperature: now.temperature_2m, feels: now.apparent_temperature, wind: Math.round(now.wind_speed_10m), humidity: now.relative_humidity_2m, night: now.is_day === 0, time: now.time, ...sky(now.weather_code) },
    days: data.daily.time.map((date, i) => ({ date, max: data.daily.temperature_2m_max[i], min: data.daily.temperature_2m_min[i], rain: data.daily.precipitation_probability_max?.[i], ...sky(data.daily.weather_code[i]) })),
    hours: (data.hourly?.time ?? []).map((time, i) => ({ time, temperature: data.hourly.temperature_2m[i], rain: data.hourly.precipitation_probability?.[i] })),
  };
}
