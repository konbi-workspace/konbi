import { describe, expect, it } from 'vitest';
import { degrees, findCity, forecast, sky } from '../src/lib/weather.js';

const api = (body) => ({ http: { fetch: async () => ({ ok: true, bodyText: JSON.stringify(body) }) } });

describe('weather', () => {
  it('names the sky', () => {
    expect([sky(0).word, sky(3).word, sky(63).word, sky(75).word, sky(95).word]).toEqual(['clear', 'cloudy', 'rain', 'snow', 'storm']);
    expect(degrees(11.6)).toBe('12°');
  });
  it('finds a city, or none', async () => {
    expect(await findCity(api({}), 'zzz', 'fr')).toBeNull();
    expect(await findCity(api({ results: [{ name: 'Lyon', country: 'France', latitude: 45, longitude: 4 }] }), 'lyon', 'fr'))
      .toEqual({ name: 'Lyon', region: 'France', latitude: 45, longitude: 4 });
  });
  it('reads now and the days', async () => {
    const got = await forecast(api({
      current: { temperature_2m: 3, apparent_temperature: 1, weather_code: 0, wind_speed_10m: 9.6 },
      daily: { time: ['2026-12-12'], temperature_2m_max: [5], temperature_2m_min: [-1], weather_code: [61] },
    }), { latitude: 1, longitude: 2 });
    expect(got.now.wind).toBe(10);
    expect(got.days[0]).toMatchObject({ date: '2026-12-12', max: 5, word: 'rain' });
  });
});
