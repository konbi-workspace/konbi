// The Events page: a city, a period, a kind of outing, and what is on.
import { createElement as h, useEffect, useMemo, useState } from 'react';
import { Alert, Button, Card, EmptyState, Input, Loading } from '@plugin-host/ui';
import { getApi } from '../lib/host.js';
import { CATEGORIES, RADIUS_KM, asCalendarEvent, findCity, nearby } from '../lib/events.js';
import { weekMovies } from '../lib/movies.js';
import { cinemasNear, shownNear } from '../lib/cinemas.js';
import { Picture } from './picture.js';

const KEY = 'city';
const PERIODS = ['today', 'weekend', 'week', 'month'];
const KINDS = ['all', ...Object.keys(CATEGORIES), 'other'];
const muted = { fontSize: 12, color: 'var(--color-muted-foreground)' };

// One colour for each kind of outing, bright enough on a light and on a dark theme.
export const COLOURS = { concert: '#a78bfa', show: '#f472b6', expo: '#60a5fa', food: '#fb923c', market: '#4ade80', family: '#facc15', other: '#94a3b8', film: '#f87171' };
const tint = (colour, percent = 16) => `color-mix(in srgb, ${colour} ${percent}%, transparent)`;
const dot = (colour) => h('span', { 'aria-hidden': true, style: { display: 'inline-block', width: 8, height: 8, borderRadius: 999, background: colour, marginInlineEnd: 6 } });
const pill = (colour, text) => h('span', { style: { padding: '1px 8px', borderRadius: 999, background: tint(colour, 22), color: 'var(--color-foreground)', fontSize: 12, whiteSpace: 'nowrap' } }, dot(colour), text);
const accent = (colour) => ({ borderInlineStart: `4px solid ${colour}`, borderRadius: 12, background: tint(colour, 7) });

const chip = (on) => ({ padding: '4px 12px', borderRadius: 999, cursor: 'pointer', font: 'inherit', fontSize: 13, whiteSpace: 'nowrap', color: 'inherit', background: on ? 'var(--color-primary)' : 'transparent', ...(on ? { color: 'var(--color-primary-foreground)' } : {}), border: `1px solid ${on ? 'var(--color-primary)' : 'var(--color-border)'}` });

export function EventsPage() {
  const api = getApi();
  const t = api.i18n.t;
  const language = String(api.i18n.locale || 'en').slice(0, 2);
  const [city, setCity] = useState(undefined);
  const [period, setPeriod] = useState('weekend');
  const [kind, setKind] = useState('all');
  const [typed, setTyped] = useState('');
  const [events, setEvents] = useState(null);
  const [problem, setProblem] = useState(null);
  const [added, setAdded] = useState({});                // uid of what is in the calendar now
  const [cinemas, setCinemas] = useState([]);
  const [nearFilms, setNearFilms] = useState(new Set());           // films a nearby event names
  const [films, setFilms] = useState(null);                 // null: not known (yet, or unreachable)

  useEffect(() => { void Promise.resolve(api.storage.get(KEY)).then((kept) => setCity(kept || null), () => setCity(null)); }, [api]);
  useEffect(() => api.storage.onChange?.((keys) => {
    if (keys.includes(KEY)) void Promise.resolve(api.storage.get(KEY)).then((kept) => { if (kept) { setEvents(null); setCity(kept); } }, () => {});
  }), [api]);
  useEffect(() => {
    if (!city) return undefined;
    let alive = true;
    setEvents(null); setProblem(null);
    nearby(api, city, period).then((found) => { if (alive) setEvents(found); }, () => { if (alive) setProblem('app.unreachable'); });
    return () => { alive = false; };
  }, [api, city, period]);

  useEffect(() => { void weekMovies(api).then(setFilms, () => setFilms(null)); }, [api]);

  useEffect(() => {
    if (!city) return undefined;
    let alive = true;
    void cinemasNear(api, city).then((list) => { if (alive) setCinemas(list); }, () => { if (alive) setCinemas([]); });
    if (films?.movies?.length) void nearby(api, city, 'week').then((found) => { if (alive) setNearFilms(shownNear(films.movies, found)); }, () => {});
    return () => { alive = false; };
  }, [api, city, films]);

  const open = (url) => Promise.resolve(api.ui.openExternalUrl(url)).catch(() => api.toast.error(t('open.failed')));
  const addToCalendar = async (x) => {
    const event = asCalendarEvent(x);
    try {
      const made = await api.calendar.createEvent(event);
      if (!made) return api.toast.error(t('calendar.failed'));
      setAdded((was) => ({ ...was, [event.uid]: true })); api.toast.success(t('calendar.added'));
    } catch { api.toast.error(t('calendar.failed')); }
  };

  const search = async (e) => {
    e.preventDefault();
    if (!typed.trim()) return;
    setProblem(null);
    try {
      const found = await findCity(api, typed.trim(), language);
      if (!found) return setProblem('search.none');
      setTyped(''); setCity(found);
      await api.storage.set(KEY, found, { sync: true });
    } catch { setProblem('app.unreachable'); }
  };

  const shown = useMemo(() => (events || []).filter((x) => kind === 'all' || x.category === kind), [events, kind]);
  const when = (x) => {
    const date = x.next.toLocaleDateString(language, { weekday: 'short', day: 'numeric', month: 'short' });
    const time = x.next.getHours() || x.next.getMinutes() ? x.next.toLocaleTimeString(language, { hour: '2-digit', minute: '2-digit' }) : '';
    return `${date}${time ? ` · ${time}` : ''}`;
  };
  if (city === undefined) return h(Loading, { label: t('app.loading') });
  return h('div', { style: { height: '100%', overflowY: 'auto', boxSizing: 'border-box' } }, h('div', { style: { display: 'flex', flexDirection: 'column', gap: 10, padding: 12, width: '100%', boxSizing: 'border-box' } },
    h('form', { onSubmit: search, style: { display: 'flex', gap: 8, maxWidth: 420 } },
      h('div', { style: { flex: 1 } }, h(Input, { value: typed, 'aria-label': t('search.label'), placeholder: city ? `${t('search.label')} (${city.name})` : t('search.label'), onChange: (e) => setTyped(e.target.value) })),
      h(Button, { type: 'submit', variant: 'secondary', icon: 'search', disabled: !typed.trim() }, t('search.button'))),
    problem ? h(Alert, { tone: 'warning' }, t(problem)) : null,
    films && films.configured && films.movies.length ? h('div', { style: { display: 'flex', flexDirection: 'column', gap: 8 } },
      h('div', { style: { fontSize: 15, fontWeight: 600 } }, dot(COLOURS.film), t('films.title')),
      h('div', { style: { display: 'flex', gap: 10, overflowX: 'auto', paddingBottom: 4 } },
        [...films.movies].sort((a, b) => Number(nearFilms.has(b.id)) - Number(nearFilms.has(a.id))).map((f) => h('div', { key: f.id, style: { flex: '0 0 230px', ...accent(COLOURS.film) } }, h(Card, null,
          h('div', { style: { display: 'flex', flexDirection: 'column', gap: 4 } },
            f.poster ? h(Picture, { url: `https://image.tmdb.org/t/p/w342${f.poster}`, height: 200 }) : null,
            h('div', { style: { ...muted, display: 'flex', justifyContent: 'space-between', gap: 8 } }, h('span', { style: { textTransform: 'capitalize' } }, new Date(`${f.date}T12:00:00`).toLocaleDateString(language, { weekday: 'short', day: 'numeric', month: 'short' })), f.rating ? h('span', null, `★ ${f.rating}`) : null),
            h('div', { style: { fontSize: 15, fontWeight: 600, lineHeight: 1.3 } }, f.title),
            nearFilms.has(f.id) ? pill(COLOURS.market, t('films.near')) : null,
            f.genres.length ? h('div', { style: muted }, f.genres.join(' · ')) : null,
            f.overview ? h('div', { style: { ...muted, display: '-webkit-box', WebkitLineClamp: 4, WebkitBoxOrient: 'vertical', overflow: 'hidden' } }, f.overview) : null,
            h(Button, { variant: 'ghost', size: 'sm', icon: 'external-link', onClick: () => open(f.link) }, t('open')))))))) : null,
    films && films.configured && films.movies.length ? h('div', { style: muted }, t('films.unknown'),
      cinemas.length ? h('span', null, ' ', t('films.cinemas'), ' ', cinemas.map((c, i) => h('span', { key: c.name }, i ? ', ' : '', c.website
        ? h('a', { href: c.website, onClick: (e) => { e.preventDefault(); open(c.website); }, style: { color: 'var(--color-primary)', cursor: 'pointer' } }, c.name) : c.name, ` (${c.km < 10 ? c.km.toFixed(1) : Math.round(c.km)} km)`))) : null) : null,
    films && !films.configured ? h('div', { style: muted }, t('films.off')) : null,
    !city ? h(EmptyState, { icon: 'ticket', title: t('empty.title'), description: t('empty.text') }) : null,
    city ? h('div', { style: { display: 'flex', flexDirection: 'column', gap: 8 } },
      h('div', { style: { fontSize: 16, fontWeight: 600 } }, city.name, h('span', { style: { ...muted, fontWeight: 400, marginLeft: 8 } }, t('around', { km: RADIUS_KM }))),
      h('div', { role: 'tablist', 'aria-label': t('period.label'), style: { display: 'flex', gap: 6, overflowX: 'auto', paddingBottom: 2 } },
        PERIODS.map((p) => h('button', { key: p, type: 'button', role: 'tab', 'aria-selected': p === period, onClick: () => setPeriod(p), style: chip(p === period) }, t(`period.${p}`)))),
      h('div', { style: { display: 'flex', gap: 6, overflowX: 'auto', paddingBottom: 2 } },
        KINDS.map((k) => h('button', { key: k, type: 'button', 'aria-pressed': k === kind, onClick: () => setKind(k), style: k === kind && k !== 'all' ? { ...chip(false), background: tint(COLOURS[k], 28), border: `1px solid ${COLOURS[k]}` } : chip(k === kind) }, k === 'all' ? null : dot(COLOURS[k]), t(`kind.${k}`))))) : null,
    city && !events && !problem ? h(Loading, { label: t('app.loading') }) : null,
    city && events && !shown.length ? h(EmptyState, { icon: 'ticket', title: t('none.title'), description: t('none.text') }) : null,
    shown.length ? h('div', { style: { display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(260px, 1fr))', gap: 10 } },
      shown.map((x) => h('div', { key: x.id + x.next.getTime(), style: accent(COLOURS[x.category]) }, h(Card, null,
        h('div', { style: { display: 'flex', flexDirection: 'column', gap: 4 } },
          x.image ? h(Picture, { url: x.image }) : null,
          h('div', { style: { ...muted, display: 'flex', justifyContent: 'space-between', gap: 8 } }, h('span', { style: { textTransform: 'capitalize' } }, when(x)), pill(COLOURS[x.category], t(`kind.${x.category}`))),
          h('div', { style: { fontSize: 15, fontWeight: 600, lineHeight: 1.3 } }, x.title),
          x.place ? h('div', { style: muted }, x.place) : null,
          h('div', { style: { ...muted, display: 'flex', flexWrap: 'wrap', columnGap: 10 } },
            x.free ? h('span', null, t('free')) : x.price ? h('span', null, x.price) : null,
            x.more > 0 ? h('span', null, t('more', { count: x.more })) : null),
          h('div', { style: { display: 'flex', flexWrap: 'wrap', gap: 6, marginTop: 2 } },
            h(Button, { variant: 'secondary', size: 'sm', icon: added[asCalendarEvent(x).uid] ? 'check' : 'calendar-plus', disabled: !!added[asCalendarEvent(x).uid], onClick: () => addToCalendar(x) }, added[asCalendarEvent(x).uid] ? t('calendar.done') : t('calendar.add')),
            x.link ? h(Button, { variant: 'ghost', size: 'sm', icon: 'external-link', onClick: () => open(x.link) }, t('open')) : null)))))) : null,
    h('div', { style: muted }, t('source'))));
}
