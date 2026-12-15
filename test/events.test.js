import { describe, expect, it } from 'vitest';
import { cinemaWeek } from '../src/lib/movies.js';
import { readCinemas, shownNear } from '../src/lib/cinemas.js';
import { asCalendarEvent, categoryOf, nearby, occurrences, readEvent, windowOf } from '../src/lib/events.js';

const monday = new Date(2026, 11, 14, 10);   // Monday 14 December 2026

describe('windows', () => {
  it('today, the weekend and the week', () => {
    expect(windowOf('today', monday).to).toEqual(new Date(2026, 11, 14));
    expect(windowOf('weekend', monday)).toEqual({ from: new Date(2026, 11, 19), to: new Date(2026, 11, 20) });
    expect(windowOf('weekend', new Date(2026, 11, 20, 9)).from).toEqual(new Date(2026, 11, 20));   // on Sunday: today only
    expect(windowOf('week', monday).to).toEqual(new Date(2026, 11, 20));
    expect(windowOf('month', monday).to).toEqual(new Date(2027, 0, 13));
  });
});

describe('occurrences', () => {
  const timings = JSON.stringify([{ begin: '2026-12-18T20:00:00+01:00', end: '2026-12-18T22:00:00+01:00' }, { begin: '2026-12-19T20:00:00+01:00', end: '2026-12-19T22:00:00+01:00' }, { begin: '2026-12-26T20:00:00+01:00', end: '2026-12-26T22:00:00+01:00' }]);
  it('keeps those inside the window, soonest first', () => {
    expect(occurrences(timings, windowOf('weekend', monday))).toHaveLength(1);
    expect(occurrences(timings, windowOf('month', monday))).toHaveLength(3);
    expect(occurrences('not json', windowOf('week', monday))).toEqual([]);
  });
  it('reads a record, and drops one with nothing in the window', () => {
    const record = { uid: '1', title_fr: ' Concert <b>jazz</b> ', timings, location_name: 'Le Bar', keywords_fr: ['Jazz'], canonicalurl: 'https://openagenda.com/x', conditions_fr: 'Gratuit' };
    const event = readEvent(record, windowOf('month', monday));
    expect(event).toMatchObject({ title: 'Concert jazz', free: true, more: 2, category: 'concert', link: 'https://openagenda.com/x' });
    expect(readEvent(record, windowOf('today', monday))).toBeNull();
    expect(event.image).toBeNull();
    expect(readEvent({ ...record, thumbnail: 'https://cdn.openagenda.com/main/a.thumb.image.jpg' }, windowOf('month', monday)).image).toContain('cdn.openagenda.com');
    expect(readEvent({ ...record, thumbnail: 'http://evil.test/a.jpg' }, windowOf('month', monday)).image).toBeNull();
    expect(readEvent({ ...record, canonicalurl: 'javascript:alert(1)' }, windowOf('month', monday)).link).toBeNull();
  });
});

describe('what is left out', () => {
  it('drops webinars and what already ended today', () => {
    const t = JSON.stringify([{ begin: '2026-12-14T08:00:00+01:00', end: '2026-12-14T09:00:00+01:00' }]);
    expect(readEvent({ uid: '1', title_fr: 'Webinaire Google', timings: t }, windowOf('month', monday), new Date('2026-12-14T00:00:00+01:00'))).toBeNull();
    expect(readEvent({ uid: '2', title_fr: 'Concert', timings: t }, windowOf('today', monday), new Date('2026-12-14T12:00:00+01:00'))).toBeNull();
  });
});

describe('categories', () => {
  it('guesses from the title and the keywords', () => {
    expect(categoryOf({ title: 'Dégustation de vins', keywords: [] })).toBe('food');
    expect(categoryOf({ title: 'Brocante', keywords: [] })).toBe('market');
    expect(categoryOf({ title: 'Réunion', keywords: [] })).toBe('other');
  });
});

describe('nearby', () => {
  it('asks the open data near the city and sorts by date', async () => {
    let asked = '';
    const api = { http: { fetch: async (url) => { asked = decodeURIComponent(url.replace(/\+/g, ' ')); return { ok: true, bodyText: JSON.stringify({ results: [
      { uid: 'b', title_fr: 'B', timings: JSON.stringify([{ begin: '2026-12-16T20:00:00+01:00', end: '2026-12-16T21:00:00+01:00' }]) },
      { uid: 'a', title_fr: 'A', timings: JSON.stringify([{ begin: '2026-12-15T20:00:00+01:00', end: '2026-12-15T21:00:00+01:00' }]) }] }) }; } } };
    const found = await nearby(api, { latitude: 48.85, longitude: 2.35 }, 'week', monday);
    expect(found.map((e) => e.title)).toEqual(['A', 'B']);
    expect(asked).toContain('POINT(2.35 48.85)');
  });
});

describe('cinema week', () => {
  it('runs Wednesday to Tuesday', () => {
    expect(cinemaWeek(new Date(2026, 11, 15))).toEqual({ from: '2026-12-09', to: '2026-12-15' });   // Tuesday
    expect(cinemaWeek(new Date(2026, 11, 16))).toEqual({ from: '2026-12-16', to: '2026-12-22' });   // Wednesday
    expect(cinemaWeek(new Date(2026, 11, 20))).toEqual({ from: '2026-12-16', to: '2026-12-22' });   // Sunday
  });
});

describe('calendar event', () => {
  it('turns an outing into an event with a stable uid', () => {
    const x = { id: '123', title: 'Concert', place: 'Le Bar', link: 'https://openagenda.com/x', next: new Date('2026-12-18T19:00:00Z'), nextEnd: new Date('2026-12-18T21:00:00Z') };
    expect(asCalendarEvent(x)).toEqual({ uid: '123-1797620400000', title: 'Concert', start: '2026-12-18T19:00:00Z', end: '2026-12-18T21:00:00Z', location: 'Le Bar', description: 'https://openagenda.com/x' });
    expect(asCalendarEvent(x).uid).toBe(asCalendarEvent({ ...x }).uid);
    expect(asCalendarEvent({ ...x, nextEnd: x.next }).end).toBe('2026-12-18T20:00:00Z');   // no end: an hour
  });
});

describe('cinemas', () => {
  it('lists the nearest, once each, with https sites only', () => {
    const city = { latitude: 45.76, longitude: 4.83 };
    const list = readCinemas({ elements: [
      { lat: 45.80, lon: 4.83, tags: { name: 'Far', website: 'http://far.test' } },
      { center: { lat: 45.761, lon: 4.83 }, tags: { name: 'Near', website: 'https://near.test' } },
      { lat: 45.761, lon: 4.83, tags: { name: 'near' } }, { lat: 45.9, lon: 4.8, tags: {} }] }, city);
    expect(list.map((c) => c.name)).toEqual(['Near', 'Far']);
    expect(list[0].website).toBe('https://near.test'); expect(list[1].website).toBeNull();
  });
  it('knows a film an event names, accents and case aside', () => {
    const films = [{ id: 1, title: 'La La Land' }, { id: 2, title: 'Le Chat Chapeauté' }, { id: 3, title: 'Up' }];
    expect([...shownNear(films, [{ title: 'Ciné-club : LE CHAT CHAPEAUTE en VF' }, { title: 'Up and running' }])]).toEqual([2]);
  });
});
