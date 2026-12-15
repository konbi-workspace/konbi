// The Events page: a city, a period, a kind of outing, and what is on.
import { createElement as h, useEffect, useMemo, useState } from 'react';
import { Alert, Button, Card, EmptyState, Input, Loading } from '@plugin-host/ui';
import { getApi } from '../lib/host.js';
import { CATEGORIES, RADIUS_KM, findCity, nearby } from '../lib/events.js';
import { weekMovies } from '../lib/movies.js';

const KEY = 'city';
const PERIODS = ['today', 'weekend', 'week', 'month'];
const KINDS = ['all', ...Object.keys(CATEGORIES), 'other'];
const muted = { fontSize: 12, color: 'var(--color-muted-foreground)' };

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
  return h('div', { style: { display: 'flex', flexDirection: 'column', gap: 10, padding: 12, width: '100%', boxSizing: 'border-box' } },
    h('form', { onSubmit: search, style: { display: 'flex', gap: 8, maxWidth: 420 } },
      h('div', { style: { flex: 1 } }, h(Input, { value: typed, 'aria-label': t('search.label'), placeholder: city ? `${t('search.label')} (${city.name})` : t('search.label'), onChange: (e) => setTyped(e.target.value) })),
      h(Button, { type: 'submit', variant: 'secondary', icon: 'search', disabled: !typed.trim() }, t('search.button'))),
    problem ? h(Alert, { tone: 'warning' }, t(problem)) : null,
    films && films.configured && films.movies.length ? h('div', { style: { display: 'flex', flexDirection: 'column', gap: 8 } },
      h('div', { style: { fontSize: 15, fontWeight: 600 } }, t('films.title')),
      h('div', { style: { display: 'flex', gap: 10, overflowX: 'auto', paddingBottom: 4 } },
        films.movies.map((f) => h('div', { key: f.id, style: { flex: '0 0 230px' } }, h(Card, null,
          h('div', { style: { display: 'flex', flexDirection: 'column', gap: 4 } },
            h('div', { style: { ...muted, display: 'flex', justifyContent: 'space-between', gap: 8 } }, h('span', { style: { textTransform: 'capitalize' } }, new Date(`${f.date}T12:00:00`).toLocaleDateString(language, { weekday: 'short', day: 'numeric', month: 'short' })), f.rating ? h('span', null, `★ ${f.rating}`) : null),
            h('div', { style: { fontSize: 15, fontWeight: 600, lineHeight: 1.3 } }, f.title),
            f.genres.length ? h('div', { style: muted }, f.genres.join(' · ')) : null,
            f.overview ? h('div', { style: { ...muted, display: '-webkit-box', WebkitLineClamp: 4, WebkitBoxOrient: 'vertical', overflow: 'hidden' } }, f.overview) : null,
            h('a', { href: f.link, target: '_blank', rel: 'noopener noreferrer', style: { fontSize: 13, color: 'var(--color-primary)' } }, t('open')))))))) : null,
    films && !films.configured ? h('div', { style: muted }, t('films.off')) : null,
    !city ? h(EmptyState, { icon: 'ticket', title: t('empty.title'), description: t('empty.text') }) : null,
    city ? h('div', { style: { display: 'flex', flexDirection: 'column', gap: 8 } },
      h('div', { style: { fontSize: 16, fontWeight: 600 } }, city.name, h('span', { style: { ...muted, fontWeight: 400, marginLeft: 8 } }, t('around', { km: RADIUS_KM }))),
      h('div', { role: 'tablist', 'aria-label': t('period.label'), style: { display: 'flex', gap: 6, overflowX: 'auto', paddingBottom: 2 } },
        PERIODS.map((p) => h('button', { key: p, type: 'button', role: 'tab', 'aria-selected': p === period, onClick: () => setPeriod(p), style: chip(p === period) }, t(`period.${p}`)))),
      h('div', { style: { display: 'flex', gap: 6, overflowX: 'auto', paddingBottom: 2 } },
        KINDS.map((k) => h('button', { key: k, type: 'button', 'aria-pressed': k === kind, onClick: () => setKind(k), style: chip(k === kind) }, t(`kind.${k}`))))) : null,
    city && !events && !problem ? h(Loading, { label: t('app.loading') }) : null,
    city && events && !shown.length ? h(EmptyState, { icon: 'ticket', title: t('none.title'), description: t('none.text') }) : null,
    shown.length ? h('div', { style: { display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(260px, 1fr))', gap: 10 } },
      shown.map((x) => h(Card, { key: x.id + x.next.getTime() },
        h('div', { style: { display: 'flex', flexDirection: 'column', gap: 4 } },
          h('div', { style: { ...muted, display: 'flex', justifyContent: 'space-between', gap: 8 } }, h('span', { style: { textTransform: 'capitalize' } }, when(x)), h('span', null, t(`kind.${x.category}`))),
          h('div', { style: { fontSize: 15, fontWeight: 600, lineHeight: 1.3 } }, x.title),
          x.place ? h('div', { style: muted }, x.place) : null,
          h('div', { style: { ...muted, display: 'flex', flexWrap: 'wrap', columnGap: 10 } },
            x.free ? h('span', null, t('free')) : x.price ? h('span', null, x.price) : null,
            x.more > 0 ? h('span', null, t('more', { count: x.more })) : null),
          x.link ? h('a', { href: x.link, target: '_blank', rel: 'noopener noreferrer', style: { fontSize: 13, color: 'var(--color-primary)' } }, t('open')) : null)))) : null,
    h('div', { style: muted }, t('source')));
}
