// Public events near a city: OpenAgenda's open data (CC BY / ODbL), through OpenDataSoft, no key.
const PLACES = 'https://geocoding-api.open-meteo.com/v1/search';
const EVENTS = 'https://public.opendatasoft.com/api/explore/v2.1/catalog/datasets/evenements-publics-openagenda/records';
export const RADIUS_KM = 20;

export const CATEGORIES = {
  concert: /concert|musique|music|jazz|rock|chanson|festival|dj|orchestre|chorale|opéra|opera|rap|électro|electro/i,
  show: /spectacle|théâtre|theatre|danse|humour|cirque|cabaret|comédie|comedie|marionnette|conte|one.?man/i,
  expo: /expo|musée|musee|galerie|photograph|peinture|sculpture|patrimoine|visite|cinéma|cinema|film/i,
  food: /gastronom|dégustation|degustation|cuisine|restaurant|vin\b|vins|bière|biere|brasserie|bar\b|cocktail|apéro|apero|brunch|oenolog|œnolog|marché de noël|marche de noel|produits locaux/i,
  market: /marché|marche\b|brocante|vide.?grenier|foire|salon|puces|artisan/i,
  family: /famille|enfant|jeune public|jeunesse|atelier|ludique|jeux/i,
};
export const categoryOf = (event) => {
  const text = `${event.title} ${event.keywords.join(' ')}`;
  return Object.keys(CATEGORIES).find((name) => CATEGORIES[name].test(text)) || 'other';
};

async function json(api, url, params) {
  const res = await api.http.fetch(`${url}?${new URLSearchParams(params)}`);
  if (!res.ok) throw new Error(`events: ${res.status}`);
  return JSON.parse(res.bodyText);
}

export async function findCity(api, name, language) {
  const found = (await json(api, PLACES, { name, count: '1', language })).results?.[0];
  return found ? { name: found.name, region: [found.admin1, found.country].filter(Boolean).join(', '), latitude: found.latitude, longitude: found.longitude } : null;
}

const day = (date) => `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}-${String(date.getDate()).padStart(2, '0')}`;

/** The window of a period, as local days: from and to (inclusive). */
export function windowOf(period, now = new Date()) {
  const start = new Date(now.getFullYear(), now.getMonth(), now.getDate());
  const plus = (n) => new Date(start.getFullYear(), start.getMonth(), start.getDate() + n);
  if (period === 'today') return { from: start, to: start };
  if (period === 'weekend') {
    const dow = start.getDay();                                      // 0 Sunday
    const saturday = dow === 0 ? plus(-1) : plus(6 - dow);
    const from = dow === 0 || dow === 6 ? start : saturday;
    return { from, to: plus(dow === 0 ? 0 : 7 - dow) };
  }
  return { from: start, to: plus(period === 'month' ? 30 : 6) };
}

/** The occurrences of one record that fall in the window, as {begin, end} Dates. */
export function occurrences(timings, window, now = new Date()) {
  let list = [];
  try { list = typeof timings === 'string' ? JSON.parse(timings) : timings || []; } catch { list = []; }
  const lo = Math.max(window.from.getTime(), now.getTime()), hi = window.to.getTime() + 86400000;
  return list.map((t) => ({ begin: new Date(t.begin), end: new Date(t.end) }))
    .filter((o) => !Number.isNaN(o.begin.getTime()) && o.end.getTime() >= lo && o.begin.getTime() < hi)
    .sort((a, b) => a.begin - b.begin);
}

const clean = (text) => String(text || '').replace(/<[^>]*>/g, ' ').replace(/\s+/g, ' ').trim();

const NOT_AN_OUTING = /webinaire|webinar|en ligne|visioconf|visio\b|réunion d'information|permanence/i;

export function readEvent(record, window, now = new Date()) {
  const when = occurrences(record.timings, window, now);
  if (!when.length || !record.title_fr || NOT_AN_OUTING.test(`${record.title_fr} ${record.location_name || ''}`)) return null;
  const event = {
    id: record.uid, title: clean(record.title_fr), place: clean(record.location_name), keywords: (record.keywords_fr || []).map(clean).filter(Boolean).slice(0, 4),
    image: /^https:\/\/cdn\.openagenda\.com\//.test(record.thumbnail || '') ? record.thumbnail : null,
    link: /^https:\/\//.test(record.canonicalurl || '') ? record.canonicalurl : null, price: clean(record.conditions_fr).slice(0, 90),
    next: when[0].begin, nextEnd: when[0].end, more: when.length - 1,
    free: /gratuit|libre|free/i.test(record.conditions_fr || ''),
  };
  event.category = categoryOf(event);
  return event;
}

export async function nearby(api, city, period, now = new Date()) {
  const window = windowOf(period, now);
  const data = await json(api, EVENTS, {
    limit: '100', order_by: 'lastdate_begin',
    where: `within_distance(location_coordinates, geom'POINT(${Number(city.longitude)} ${Number(city.latitude)})', ${RADIUS_KM}km) AND firstdate_begin <= date'${day(new Date(window.to.getTime() + 86400000))}' AND lastdate_end >= date'${day(window.from)}'`,
    select: 'uid,thumbnail,title_fr,location_name,keywords_fr,canonicalurl,conditions_fr,timings',
  });
  const seen = new Set();
  return (data.results || []).map((r) => readEvent(r, window, now)).filter((e) => e && !seen.has(e.title + e.next) && seen.add(e.title + e.next))
    .sort((a, b) => a.next - b.next);
}

const iso = (d) => d.toISOString().replace(/\.\d{3}Z$/, 'Z');

/** An outing as a calendar event (api.calendar.createEvent); the same uid, so adding twice makes one. */
export function asCalendarEvent(event) {
  const end = event.nextEnd > event.next ? event.nextEnd : new Date(event.next.getTime() + 3600000);
  return {
    uid: `${String(event.id).replace(/[^A-Za-z0-9._:-]/g, '').slice(0, 60)}-${event.next.getTime()}`,
    title: event.title.slice(0, 200), start: iso(event.next), end: iso(end),
    ...(event.place ? { location: event.place.slice(0, 200) } : {}),
    ...(event.link ? { description: event.link } : {}),
  };
}
