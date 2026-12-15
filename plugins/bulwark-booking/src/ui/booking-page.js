// The Appointments page: your link, your types, what is booked.
import { createElement as h, useCallback, useEffect, useRef, useState } from 'react';
import { Alert, Button, Card, Checkbox, EmptyState, Field, Input, ListRow, Loading, Page, PageHeader, Select, Switch } from '@plugin-host/ui';
import { getApi } from '../lib/host.js';
import { ask } from '../lib/service.js';
import { blank, DAYS, dayName, DURATIONS, fromForm, toForm, withType } from '../lib/types.js';

const muted = { fontSize: 12, color: 'var(--color-muted-foreground)' };
const row = { display: 'flex', flexWrap: 'wrap', gap: 8, alignItems: 'center' };
const HORIZON = 30;                                     // booking-service slots.py

/** A button that asks once more, in place: no dialog in a plugin's frame. */
function Sure({ label, sure, onSure, ...rest }) {
  const [asked, setAsked] = useState(false);
  return h(Button, { variant: asked ? 'destructive' : 'ghost', size: 'sm', ...rest, onClick: () => (asked ? (setAsked(false), onSure()) : setAsked(true)), onBlur: () => setAsked(false) }, asked ? sure : label);
}

function TypeForm({ t, language, initial, busy, onSave, onClose }) {
  const [type, setType] = useState(initial);
  const set = (key) => (value) => setType((now) => ({ ...now, [key]: value }));
  const time = (key, label) => h(Field, { label }, h(Input, { type: 'time', value: type[key], onChange: (e) => set(key)(e.target.value) }));
  return h('form', { onSubmit: (e) => { e.preventDefault(); onSave(fromForm(type)); }, style: { display: 'grid', gap: 12, padding: '12px 0' } },
    h(Field, { label: t('type.title') }, h(Input, { value: type.title, required: true, maxLength: 80, onChange: (e) => set('title')(e.target.value) })),
    h(Field, { label: t('type.duration') }, h(Select, { value: String(type.minutes), onChange: (v) => set('minutes')(Number(v)), options: DURATIONS.map((n) => ({ value: String(n), label: t('type.minutes', { n }) })) })),
    h('fieldset', { style: { border: 0, padding: 0, margin: 0 } },
      h('legend', { style: { fontSize: 13, fontWeight: 500, marginBottom: 6 } }, t('type.days')),
      h('div', { style: { ...row, gap: 14 } }, DAYS.map((d) => h(Checkbox, {
        key: d, label: dayName(d, language), checked: type.days.includes(d),
        onChange: (on) => set('days')(on ? [...type.days, d].sort() : type.days.filter((x) => x !== d)),
      })))),
    h('div', { style: row }, time('from', t('type.from')), time('to', t('type.to'))),
    h('div', null, h('div', { style: muted }, t('type.second')), h('div', { style: row }, time('from2', t('type.from')), time('to2', t('type.to')))),
    h('div', { style: row }, h(Switch, { checked: type.meeting, onChange: set('meeting'), label: t('type.meeting') }),
      h('div', null, h('div', { style: { fontSize: 14 } }, t('type.meeting')), h('div', { style: muted }, t('type.meetingHint')))),
    type.meeting ? null : h(Field, { label: t('type.place') }, h(Input, { value: type.place, maxLength: 120, placeholder: t('type.placeHint'), onChange: (e) => set('place')(e.target.value) })),
    h('div', { style: row }, h(Button, { type: 'submit', busy }, t('type.save')), h(Button, { variant: 'ghost', onClick: onClose }, t('type.close'))));
}

export function BookingPage() {
  const api = getApi();
  const t = api.i18n.t;
  const language = String(api.i18n.locale || 'en').slice(0, 2);
  const [data, setData] = useState(null);
  const [problem, setProblem] = useState(null);
  const [editing, setEditing] = useState(null);           // the form's type, or null
  const [busy, setBusy] = useState(false);
  const linkRef = useRef(null);

  const run = useCallback(async (op, more, done) => {
    setBusy(true); setProblem(null);
    try {
      setData(await ask(api, op, more));
      if (done) api.toast.success(t(done));
      return true;
    } catch (error) {
      setProblem(error.status === 400 ? 'type.invalid' : 'app.unreachable');
      return false;
    } finally { setBusy(false); }
  }, [api, t]);
  useEffect(() => { void run('view'); }, [run]);

  if (!data) return problem ? h(Page, null, h(Alert, { tone: 'warning' }, t(problem))) : h(Loading, { label: t('app.loading') });

  const copy = async () => {
    try { await navigator.clipboard.writeText(data.link); api.toast.success(t('link.copied')); }
    catch { linkRef.current?.focus(); linkRef.current?.select(); api.toast.info(t('link.byhand')); }
  };
  const save = async (type) => { if (await run('save', { types: withType(data.types, type) }, 'type.saved')) setEditing(null); };
  const join = async (booked) => {
    try {
      const { url, invite, title } = await ask(api, 'join', { token: booked.token });
      await api.ui.openMeeting({ url: `${url}&lang=${language}`, invite, title });
    } catch { setProblem('app.unreachable'); }
  };
  const when = (seconds) => new Date(seconds * 1000).toLocaleString(language, { weekday: 'short', day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit', timeZone: data.zone });
  const about = (k) => [t('type.minutes', { n: k.minutes }), k.days.map((d) => dayName(d, language)).join(' '), k.hours.map(([a, b]) => `${a}–${b}`).join(', '), k.meeting ? t('type.video') : k.place].filter(Boolean).join(' · ');

  return h(Page, null,
    h(PageHeader, { title: t('page.title') }),
    problem ? h(Alert, { tone: 'warning' }, t(problem)) : null,
    h(Card, { title: t('link.title') },
      h('div', { style: row },
        h('div', { style: { flex: 1, minWidth: 220 } }, h(Input, { ref: linkRef, readOnly: true, value: data.link, 'aria-label': t('link.title'), onFocus: (e) => e.target.select() })),
        h(Button, { icon: 'copy', onClick: () => void copy() }, t('link.copy')),
        h(Button, { variant: 'secondary', icon: 'external-link', onClick: () => void api.ui.openExternalUrl(data.link) }, t('link.open')),
        h(Sure, { label: t('link.new'), sure: t('link.newConfirm'), onSure: () => void run('renew') })),
      h('div', { style: { ...muted, marginTop: 8 } }, t('link.hint'))),
    h(Card, { title: t('types.title') },
      data.types.length === 0 && !editing ? h(EmptyState, { icon: 'calendar-clock', title: t('types.none') }) : null,
      h('div', { role: 'list' }, data.types.map((k) => h(ListRow, {
        key: k.id, title: k.title, subtitle: about(k),
        actions: h('span', { style: row },
          h(Button, { variant: 'ghost', size: 'sm', onClick: () => setEditing(toForm(k)) }, t('type.edit')),
          h(Sure, { label: t('type.delete'), sure: t('type.confirm'), onSure: () => void run('save', { types: data.types.filter((x) => x.id !== k.id) }) })),
      }))),
      editing
        ? h(TypeForm, { key: editing.id || 'new', t, language, initial: editing, busy, onSave: (type) => void save(type), onClose: () => setEditing(null) })
        : h('div', { style: { marginTop: 8 } }, h(Button, { variant: 'secondary', icon: 'plus', onClick: () => setEditing({ ...blank(), meeting: data.meetings }) }, t('types.add')))),
    h(Card, { title: t('next.title') },
      data.bookings.length === 0 ? h('div', { style: muted }, t('next.none')) : null,
      h('div', { role: 'list' }, data.bookings.map((b) => h(ListRow, {
        key: b.token, title: `${when(b.start)} — ${b.name}`, subtitle: [b.title, b.email, b.note].filter(Boolean).join(' · '),
        actions: h('span', { style: row },
          b.room ? h(Button, { variant: 'secondary', size: 'sm', icon: 'video', onClick: () => void join(b) }, t('next.join')) : null,
          h(Sure, { label: t('next.cancel'), sure: t('next.cancelConfirm'), onSure: () => void run('cancel', { token: b.token }, 'next.cancelled') })),
      })))),
    h('div', { style: muted }, t('zone.note', { zone: data.zone, n: HORIZON })));
}
