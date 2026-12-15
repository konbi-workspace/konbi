// The memos' calendar, drawn like the webmail's Calendar mini calendar (components/calendar/mini-calendar.tsx):
// the month with chevrons, a header that opens the months then the years, round days, today filled, the
// chosen day tinted and a dot under the days that have memos. A click on a day picks it, another click lets it go.
import { createElement as h, useMemo, useState } from 'react';
import { Icon, ToolbarButton } from '@plugin-host/ui';
import { tr } from '../lib/i18n.js';

const same = (a, b) => a.getFullYear() === b.getFullYear() && a.getMonth() === b.getMonth() && a.getDate() === b.getDate();
const keyOf = (d) => `${d.getFullYear()}-${d.getMonth()}-${d.getDate()}`;
const first = (locale) => { try { const i = new Intl.Locale(locale || navigator.language); return ((i.getWeekInfo?.() ?? i.weekInfo)?.firstDay ?? 1) % 7; } catch { return 1; } };

const round = (on) => ({ display: 'flex', alignItems: 'center', justifyContent: 'center', width: 28, height: 28, borderRadius: '50%', position: 'relative', fontSize: 12, ...on });
const tap = { background: 'none', border: 0, padding: 0, font: 'inherit', color: 'inherit', cursor: 'pointer' };

/** `stamps`: the dates (Date) of the memos; `value`: the day chosen, or null; `onChange(day|null)`. */
export function MemosCalendar({ locale, stamps, value, onChange }) {
  const [shown, setShown] = useState(() => value ?? new Date());
  const [pick, setPick] = useState('days');                 // days, months, years
  const today = new Date();
  const start = first(locale);
  const month = (d, style = 'long') => new Intl.DateTimeFormat(locale, { month: style }).format(d);
  const marked = useMemo(() => new Set(stamps.map(keyOf)), [stamps]);

  const weeks = useMemo(() => {
    const day1 = new Date(shown.getFullYear(), shown.getMonth(), 1);
    const from = new Date(day1); from.setDate(1 - ((day1.getDay() - start + 7) % 7));
    const rows = [];
    for (let w = 0; w < 6; w += 1) {
      const row = [];
      for (let i = 0; i < 7; i += 1) { const d = new Date(from); d.setDate(from.getDate() + w * 7 + i); row.push(d); }
      if (w >= 4 && row[0].getMonth() !== shown.getMonth()) break;
      rows.push(row);
    }
    return rows;
  }, [shown, start]);
  const heads = weeks[0].map((d) => new Intl.DateTimeFormat(locale, { weekday: 'narrow' }).format(d));

  const decade = Math.floor(shown.getFullYear() / 10) * 10;
  const move = (n) => setShown((d) => (pick === 'days' ? new Date(d.getFullYear(), d.getMonth() + n, 1)
    : pick === 'months' ? new Date(d.getFullYear() + n, d.getMonth(), 1) : new Date(d.getFullYear() + 10 * n, d.getMonth(), 1)));
  const label = pick === 'days' ? new Intl.DateTimeFormat(locale, { month: 'long', year: 'numeric' }).format(shown) : pick === 'months' ? String(shown.getFullYear()) : `${decade}–${decade + 9}`;

  const cell = (text, on, current, click, faded) => h('button', { key: text, type: 'button', onClick: click, 'aria-pressed': on, 'aria-current': current ? 'date' : undefined,
    style: { ...tap, padding: '8px 0', fontSize: 12, borderRadius: 6, background: on ? 'var(--color-primary)' : 'transparent', color: on ? 'var(--color-primary-foreground)' : faded ? 'var(--color-muted-foreground)' : current ? 'var(--color-primary)' : 'inherit', fontWeight: current && !on ? 700 : 400 } }, text);

  return h('div', { 'data-testid': 'memos-calendar', style: { userSelect: 'none', padding: '4px 12px 8px' } },
    h('div', { style: { display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: 8 } },
      h(ToolbarButton, { icon: 'chevron-left', label: tr('Previous'), compact: true, onClick: () => move(-1) }),
      h('button', { type: 'button', disabled: pick === 'years', onClick: () => setPick(pick === 'days' ? 'months' : 'years'), style: { ...tap, display: 'inline-flex', alignItems: 'center', gap: 4, fontSize: 14, fontWeight: 500, padding: '4px 8px', borderRadius: 6, cursor: pick === 'years' ? 'default' : 'pointer' } },
        label, pick === 'years' ? null : h(Icon, { name: 'chevron-down', size: 'xs' })),
      h(ToolbarButton, { icon: 'chevron-right', label: tr('Next'), compact: true, onClick: () => move(1) })),
    pick === 'days' ? h('table', { role: 'grid', 'aria-label': label, style: { width: '100%', borderCollapse: 'collapse', tableLayout: 'fixed' } },
      h('thead', null, h('tr', null, heads.map((d, i) => h('th', { key: i, scope: 'col', style: { fontSize: 10, fontWeight: 500, color: 'var(--color-muted-foreground)', padding: '4px 0', textAlign: 'center' } }, d)))),
      h('tbody', null, weeks.map((row) => h('tr', { key: keyOf(row[0]) }, row.map((d) => {
        const inMonth = d.getMonth() === shown.getMonth();
        const chosen = value && same(d, value);
        const now = same(d, today);
        return h('td', { key: keyOf(d), role: 'gridcell', 'aria-selected': Boolean(chosen), style: { padding: 0, textAlign: 'center' } },
          h('button', { type: 'button', 'data-day': keyOf(d), 'aria-current': now ? 'date' : undefined, onClick: () => onChange(chosen ? null : d), title: new Intl.DateTimeFormat(locale, { dateStyle: 'full' }).format(d),
            style: { ...tap, display: 'inline-flex', width: '100%', height: 28, alignItems: 'center', justifyContent: 'center' } },
            h('span', { style: round({ color: now ? 'var(--color-primary-foreground)' : inMonth ? 'inherit' : 'var(--color-muted-foreground)', background: now ? 'var(--color-primary)' : chosen ? 'color-mix(in srgb, var(--color-primary) 15%, transparent)' : 'transparent', fontWeight: now || chosen ? 600 : 400, ...(chosen && !now ? { color: 'var(--color-primary)' } : {}) }) },
              d.getDate(),
              marked.has(keyOf(d)) && !chosen && !now ? h('span', { 'aria-hidden': true, style: { position: 'absolute', top: 'calc(50% + 0.55em)', left: '50%', transform: 'translateX(-50%)', width: 4, height: 4, borderRadius: '50%', background: 'var(--color-primary)' } }) : null)));
      }))))) : null,
    pick === 'months' ? h('div', { role: 'group', 'aria-label': label, style: { display: 'grid', gridTemplateColumns: 'repeat(3, 1fr)', gap: 4, padding: '4px 0' } },
      Array.from({ length: 12 }, (_, m) => cell(month(new Date(2000, m, 1), 'short'), value && value.getMonth() === m && value.getFullYear() === shown.getFullYear(), today.getMonth() === m && today.getFullYear() === shown.getFullYear(), () => { setShown(new Date(shown.getFullYear(), m, 1)); setPick('days'); }))) : null,
    pick === 'years' ? h('div', { role: 'group', 'aria-label': label, style: { display: 'grid', gridTemplateColumns: 'repeat(3, 1fr)', gap: 4, padding: '4px 0' } },
      Array.from({ length: 12 }, (_, i) => decade - 1 + i).map((y) => cell(String(y), value && value.getFullYear() === y, today.getFullYear() === y, () => { setShown(new Date(y, shown.getMonth(), 1)); setPick('months'); }, y < decade || y > decade + 9))) : null);
}
