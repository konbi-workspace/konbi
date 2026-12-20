// The Weather page: a city to type, what it is like there now, and the week.
import { createElement as h, useCallback, useEffect, useState } from 'react';
import { Alert, Button, Card, EmptyState, Input, Loading } from '@plugin-host/ui';
import { KEY, showOnCalendar } from '../lib/calendar.js';
import { getApi } from '../lib/host.js';
import { degrees, findCity, forecast } from '../lib/weather.js';
import { FujiScene } from './fuji.js';
import { Hours } from './hours.js';
import { Details } from './details.js';

const muted = { fontSize: 12, color: 'var(--color-muted-foreground)' };

export function WeatherPage() {
  const api = getApi();
  const t = api.i18n.t;
  const language = String(api.i18n.locale || 'en').slice(0, 2);
  const [city, setCity] = useState(undefined);           // undefined: the kept one isn't read yet
  const [weather, setWeather] = useState(null);
  const [typed, setTyped] = useState('');
  const [problem, setProblem] = useState(null);
  const [picked, setPicked] = useState(0);                  // the day shown large: today at first

  useEffect(() => {
    void Promise.resolve(api.storage.get(KEY)).then((kept) => {
      setCity(kept || null);
      // A city kept by an earlier version stayed in one browser: keep it with the account.
      if (kept) void api.storage.set(KEY, kept, { sync: true });
    }, () => setCity(null));
  }, [api]);

  // The city kept with the account can come after the page read (just signed in, chosen on
  // another device): read it again then. A webmail before konbi103 has no onChange.
  useEffect(() => api.storage.onChange?.((keys) => {
    if (!keys.includes(KEY)) return;
    void Promise.resolve(api.storage.get(KEY)).then((kept) => {
      if (!kept) return;
      setWeather(null); setPicked(0); setCity(kept);
    }, () => {});
  }), [api]);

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
      setTyped(''); setWeather(null); setPicked(0); setCity(found);
      await api.storage.set(KEY, found, { sync: true });     // the same city on every device
    } catch { setProblem('app.unreachable'); }
  };

  const day = (date, weekday = 'long') => new Date(`${date}T12:00:00`).toLocaleDateString(language, { weekday, ...(weekday === 'long' ? { day: 'numeric', month: 'long' } : {}) });
  if (city === undefined) return h(Loading, { label: t('app.loading') });
  const shown = weather && (weather.days[picked] ? picked : 0);
  const chosen = weather?.days[shown];
  const today = shown === 0;
  const word = weather && (today ? (weather.now.night && ['clear', 'cloudy'].includes(weather.now.word) ? 'night' : weather.now.word) : chosen.word);
  // The whole width, and tight enough that half a screen shows it all.
  return h('div', { style: { display: 'flex', flexDirection: 'column', gap: 10, padding: 12, width: '100%', boxSizing: 'border-box' } },
    h('form', { onSubmit: search, style: { display: 'flex', gap: 8, maxWidth: 420 } },
      h('div', { style: { flex: 1 } }, h(Input, { value: typed, 'aria-label': t('search.label'), placeholder: t('search.label'), onChange: (e) => setTyped(e.target.value) })),
      h(Button, { type: 'submit', variant: 'secondary', icon: 'search', disabled: !typed.trim() }, t('search.button'))),
    problem ? h(Alert, { tone: 'warning' }, t(problem)) : null,
    !city ? h(EmptyState, { icon: 'sun', title: t('empty.title'), description: t('empty.text') }) : null,
    city && !weather && !problem ? h(Loading, { label: t('app.loading') }) : null,
    city && weather ? h('div', { 'data-testid': 'weather-hero', style: { display: 'flex', flexWrap: 'wrap', alignItems: 'center', gap: 12, border: '1px solid var(--color-border)', borderRadius: 16, padding: '10px 16px' } },
      h('div', { style: { flex: '0 1 230px' } },
        h('div', { style: { fontSize: 16, fontWeight: 600 } }, city.name),
        h('div', { style: muted }, today ? city.region : day(chosen.date)),
        h('div', { style: { fontSize: 'clamp(38px, 5vw, 60px)', fontWeight: 700, lineHeight: 1.15 } }, degrees(today ? weather.now.temperature : chosen.max)),
        h('div', { style: { fontSize: 15, marginBottom: 4 } }, t(`sky.${today ? weather.now.word : chosen.word}`)),
        h('div', { style: { ...muted, display: 'flex', flexWrap: 'wrap', columnGap: 10 } },
          today ? h('span', null, t('now.feels', { value: degrees(weather.now.feels) })) : h('span', null, `${degrees(chosen.max)} / ${degrees(chosen.min)}`),
          Number.isFinite(chosen.rain) ? h('span', null, t('now.rain', { value: chosen.rain })) : null,
          today ? h('span', null, t('now.wind', { value: weather.now.wind })) : null,
          today && Number.isFinite(weather.now.humidity) ? h('span', null, t('now.humidity', { value: weather.now.humidity })) : null)),
      h('div', { style: { flex: '1 1 220px', minWidth: 0 } },
        h(FujiScene, { word, title: t(`sky.${today ? weather.now.word : chosen.word}`), style: { height: 'clamp(130px, 22vw, 320px)' } }))) : null,
    city && weather ? h('div', { role: 'tablist', 'aria-label': t('days.title'), style: { display: 'grid', gridAutoFlow: 'column', gridAutoColumns: 'minmax(64px, 1fr)', gap: 8, overflowX: 'auto', flex: 'none', padding: 2 } },
      weather.days.map((d, i) => h('button', { key: d.date, type: 'button', role: 'tab', 'aria-selected': i === shown, onClick: () => setPicked(i), title: day(d.date),
        style: { padding: 0, borderRadius: 12, overflow: 'hidden', cursor: 'pointer', font: 'inherit', color: 'inherit', background: 'transparent', border: `2px solid ${i === shown ? 'var(--color-primary)' : 'var(--color-border)'}` } },
      h('div', { style: { fontSize: 12.5, fontWeight: 600, padding: '4px 0', textTransform: 'capitalize' } }, day(d.date, 'short')),
      h(FujiScene, { word: d.word, small: true, title: t(`sky.${d.word}`) }),
      h('div', { style: { fontSize: 12.5, padding: '4px 0' } }, `${degrees(d.max)} `, h('span', { style: muted }, degrees(d.min)))))) : null,
    city && weather && weather.hours.length ? h(Card, { title: t('hours.title') }, h(Hours, { hours: weather.hours, date: chosen.date, from: today ? weather.now.time : undefined, label: t('hours.title'), t })) : null,
    city && weather ? h(Details, { day: chosen, now: today ? weather.now : null, t, clockOf: (time) => (time ? time.slice(11, 16) : '–') }) : null,
    h('div', { style: muted }, t('source')));
}
