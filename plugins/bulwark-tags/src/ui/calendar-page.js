// Tags inside Calendar: an entry in its side menu (under Weather and Team) opening the tags as a
// list; a press on one shows the events that carry it (about six months either side of today).
import { createElement as h, useEffect, useState } from 'react';
import { Icon, Loading } from '@plugin-host/ui';
import { getApi } from '../lib/host.js';
import { tagService } from '../lib/service.js';
import { eventsOf } from '../lib/events.js';
import { openEvent } from '../lib/items.js';

const muted = 'var(--color-muted-foreground)';
const plain = { border: 0, background: 'none', cursor: 'pointer', font: 'inherit', color: 'inherit', textAlign: 'start', boxSizing: 'border-box' };
const when = (time, locale) => { const d = new Date(time); return Number.isNaN(d.getTime()) ? '' : d.toLocaleString(locale, { weekday: 'short', day: 'numeric', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit' }); };

export function CalendarTagsPage() {
  const api = getApi();
  const t = api.i18n.t;
  const locale = api.i18n.locale || undefined;
  const [tags, setTags] = useState(null);
  const [chosen, setChosen] = useState(null);
  const [events, setEvents] = useState(null);

  useEffect(() => {
    void tagService(api).then((s) => (s ? s.list() : null)).then((r) => setTags(r ? r.tags : false), () => setTags(false));
  }, [api]);
  useEffect(() => {
    if (!chosen) { setEvents(null); return undefined; }
    let live = true;
    setEvents(null);
    void eventsOf(api, chosen).then((e) => { if (live) setEvents(e ?? []); }, () => { if (live) setEvents([]); });
    return () => { live = false; };
  }, [chosen?.id]);

  if (tags === false) return h('p', { style: { padding: 16, color: muted } }, t('panel.unavailable'));
  if (!tags) return h(Loading, { label: t('panel.loading') });

  const chip = (x) => h('button', { key: x.id, type: 'button', 'data-testid': 'cal-tag', 'aria-pressed': chosen?.id === x.id,
    onClick: () => setChosen(chosen?.id === x.id ? null : x),
    style: { ...plain, display: 'inline-flex', alignItems: 'center', gap: 6, padding: '5px 12px', borderRadius: 999, fontSize: 14, border: '1px solid var(--color-border)', ...(chosen?.id === x.id ? { fontWeight: 500, background: 'color-mix(in srgb, var(--color-primary) 14%, transparent)' } : {}) } },
  h('span', { style: { display: 'flex', color: x.color } }, h(Icon, { name: 'tag', size: 'sm' })), x.name);

  const sorted = events ? [...events].sort((a, b) => String(a.start).localeCompare(String(b.start))) : null;
  return h('div', { style: { height: '100%', overflowY: 'auto', padding: 16, color: 'var(--color-foreground)', background: 'var(--color-background)' } },
    h('div', { style: { maxWidth: 760, margin: '0 auto', display: 'flex', flexDirection: 'column', gap: 14 } },
      h('h1', { style: { margin: 0, fontSize: 16, fontWeight: 600 } }, t('panel.title')),
      tags.length ? h('div', { style: { display: 'flex', flexWrap: 'wrap', gap: 8 } }, tags.map(chip)) : h('p', { style: { color: muted } }, t('panel.none')),
      !chosen && tags.length ? h('p', { style: { color: muted, fontSize: 13, margin: 0 } }, t('calendar.pick')) : null,
      chosen && !sorted ? h(Loading, { label: t('panel.loading') }) : null,
      sorted && !sorted.length ? h('p', { 'data-testid': 'cal-none', style: { color: muted } }, t('calendar.none', { tag: chosen.name })) : null,
      sorted ? sorted.map((e) => h('button', { key: e.id, type: 'button', 'data-testid': 'cal-event', onClick: () => openEvent(api, e),
        style: { ...plain, display: 'flex', alignItems: 'center', gap: 12, width: '100%', padding: '8px 12px', borderRadius: 10, fontSize: 14, border: '1px solid var(--color-border)' } },
      h('span', { style: { flex: 1, minWidth: 0, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' } }, e.title || t('panel.noTitle')),
      h('span', { style: { fontSize: 12.5, color: muted } }, when(e.start, locale)))) : null));
}
