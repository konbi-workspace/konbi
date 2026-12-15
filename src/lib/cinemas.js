// Cinemas around a city, from OpenStreetMap (Overpass). They say where films are shown, not which.
const OVERPASS = 'https://overpass-api.de/api/interpreter';
const kept = new Map();

const km = (a, b) => {
  const rad = (x) => (x * Math.PI) / 180;
  const dLat = rad(b.lat - a.latitude), dLon = rad(b.lon - a.longitude);
  const h = Math.sin(dLat / 2) ** 2 + Math.cos(rad(a.latitude)) * Math.cos(rad(b.lat)) * Math.sin(dLon / 2) ** 2;
  return 6371 * 2 * Math.asin(Math.sqrt(h));
};

export function readCinemas(data, city) {
  const seen = new Set();
  return (data.elements || []).map((e) => {
    const at = { lat: e.lat ?? e.center?.lat, lon: e.lon ?? e.center?.lon };
    const site = e.tags?.website || e.tags?.['contact:website'] || '';
    return { name: String(e.tags?.name || '').trim(), website: /^https:\/\//.test(site) ? site : null, km: Number.isFinite(at.lat) ? km(city, at) : Infinity };
  }).filter((c) => c.name && Number.isFinite(c.km) && !seen.has(c.name.toLowerCase()) && seen.add(c.name.toLowerCase()))
    .sort((a, b) => a.km - b.km).slice(0, 6);
}

export async function cinemasNear(api, city) {
  const key = `${city.latitude},${city.longitude}`;
  if (!kept.has(key)) {
    const query = `[out:json][timeout:15];nwr["amenity"="cinema"](around:15000,${Number(city.latitude)},${Number(city.longitude)});out center tags 60;`;
    kept.set(key, api.http.fetch(`${OVERPASS}?${new URLSearchParams({ data: query })}`).then((res) => {
      if (!res.ok) throw new Error(`cinemas: ${res.status}`);
      return readCinemas(JSON.parse(res.bodyText), city);
    }).catch((e) => { kept.delete(key); throw e; }));
  }
  return kept.get(key);
}

const plain = (s) => String(s || '').toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/[^a-z0-9]+/g, ' ').trim();

/** The films some event near the city names in its title (a cinema that published its screening). */
export function shownNear(films, events) {
  const titles = events.map((e) => plain(e.title));
  return new Set(films.filter((f) => { const p = plain(f.title); return p.length >= 4 && titles.some((t) => t.includes(p)); }).map((f) => f.id));
}
