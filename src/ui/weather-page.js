// The Weather page: a city to type, what it is like there now, and the week.
import { createElement as h, useCallback, useEffect, useState } from 'react';
import { Alert, Button, Card, EmptyState, Icon, Input, ListRow, Loading, Page, PageHeader } from '@plugin-host/ui';
import { KEY, showOnCalendar } from '../lib/calendar.js';
import { getApi } from '../lib/host.js';
import { degrees, findCity, forecast } from '../lib/weather.js';

const muted = { fontSize: 12, color: 'var(--color-muted-foreground)' };

export function WeatherPage() {
  const api = getApi();
  const t = api.i18n.t;
  const language = String(api.i18n.locale || 'en').slice(0, 2);
  const [city, setCity] = useState(undefined);           // undefined: the kept one isn't read yet
  const [weather, setWeather] = useState(null);
  const [typed, setTyped] = useState('');
  const [problem, setProblem] = useState(null);

  useEffect(() => {
    void Promise.resolve(api.storage.get(KEY)).then((kept) => {
      setCity(kept || null);
      // A city kept by an earlier version stayed in one browser: keep it with the account.
      if (kept) void api.storage.set(KEY, kept, { sync: true });
    }, () => setCity(null));
  }, [api]);

  const load = useCallback(async (where) => {
    setProblem(null);
    try {
      const found = await forecast(api, where);
      setWeather(found);
      void showOnCalendar(api, where, found).catch(() => {});
    } catch { setProblem('app.unreachable'); }
  }, [api]);
  useEffect(() => { if (city) void load(city); }, [city, load]);

  const search = async (e) => {
    e.preventDefault();
    if (!typed.trim()) return;
    setProblem(null);
    try {
      const found = await findCity(api, typed.trim(), language);
      if (!found) return setProblem('search.none');
      setTyped(''); setWeather(null); setCity(found);
      await api.storage.set(KEY, found, { sync: true });     // the same city on every device
    } catch { setProblem('app.unreachable'); }
  };

  const day = (date) => new Date(`${date}T12:00:00`).toLocaleDateString(language, { weekday: 'long', day: 'numeric' });
  if (city === undefined) return h(Loading, { label: t('app.loading') });
  return h(Page, null,
    h(PageHeader, { title: t('page.title') }),
    h('form', { onSubmit: search, style: { display: 'flex', gap: 8 } },
      h('div', { style: { flex: 1 } }, h(Input, { value: typed, 'aria-label': t('search.label'), placeholder: t('search.label'), onChange: (e) => setTyped(e.target.value) })),
      h(Button, { type: 'submit', variant: 'secondary', icon: 'search', disabled: !typed.trim() }, t('search.button'))),
    problem ? h(Alert, { tone: 'warning' }, t(problem)) : null,
    !city ? h(EmptyState, { icon: 'sun', title: t('empty.title'), description: t('empty.text') }) : null,
    city && !weather && !problem ? h(Loading, { label: t('app.loading') }) : null,
    city && weather ? h(Card, { title: city.region ? `${city.name} — ${city.region}` : city.name },
      h('div', { style: { display: 'flex', alignItems: 'center', gap: 16 } },
        h(Icon, { name: weather.now.icon, className: 'w-12 h-12' }),
        h('div', { style: { fontSize: 44, fontWeight: 600, lineHeight: 1 } }, degrees(weather.now.temperature)),
        h('div', null,
          h('div', { style: { fontSize: 15 } }, t(`sky.${weather.now.word}`)),
          h('div', { style: muted }, t('now.feels', { value: degrees(weather.now.feels) })),
          h('div', { style: muted }, t('now.wind', { value: weather.now.wind }))))) : null,
    city && weather ? h(Card, { title: t('days.title') },
      h('div', { role: 'list' }, weather.days.map((d) => h(ListRow, {
        key: d.date, title: day(d.date), subtitle: t(`sky.${d.word}`), icon: h(Icon, { name: d.icon }),
        actions: h('span', { style: { fontSize: 14 } }, `${degrees(d.max)} `, h('span', { style: muted }, degrees(d.min))),
      })))) : null,
    h('div', { style: muted }, t('source')));
}
