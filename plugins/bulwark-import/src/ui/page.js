// The Import page in Settings: a form, what was found, then the import as it goes.
import { createElement as h, useEffect, useState } from 'react';
import { Alert, Button, Field, Input, Loading, Stack, Text } from '@plugin-host/ui';
import { errorText, importService, localeOf } from '../lib/service.js';
import { count, days, percent, size, when } from '../lib/format.js';

const APP_PASSWORDS = 'https://myaccount.google.com/apppasswords';
const ACTIVE = ['queued', 'running', 'paused', 'attention'];
const POLL_MS = 10_000;

export function ImportPage({ api }) {
  const [svc, setSvc] = useState(undefined);
  const [job, setJob] = useState(null);
  useEffect(() => {
    importService(api).then(async (s) => {
      if (s) setJob(await s.get());
      setSvc(s);
    }).catch(() => setSvc(null));
  }, []);
  const active = ACTIVE.includes(job?.state);
  useEffect(() => {
    if (!svc || !active) return undefined;
    const timer = setInterval(() => { svc.get().then(setJob, () => {}); }, POLL_MS);
    return () => clearInterval(timer);
  }, [svc, active]);
  if (svc === undefined) return h(Loading, null);
  if (!svc) return h('div', { style: { padding: 16 } }, h(Alert, { tone: 'warning' }, api.i18n.t('unavailable')));
  return h(View, { api, svc, job, onJob: setJob });
}

export function View({ api, svc, job, onJob }) {
  const t = api.i18n.t;
  return h('div', { style: { maxWidth: 520, padding: '16px 4px' } },
    h(Stack, null,
      h('h2', { style: { font: 'inherit', fontWeight: 600, fontSize: 18, margin: 0 } }, t('title')),
      h(Text, { tone: 'muted' }, t('intro')),
      ACTIVE.includes(job?.state)
        ? h(Running, { api, svc, job, onJob })
        : [
          job?.state === 'done' ? h(Alert, { key: 'done', tone: 'success' }, t('done', { address: job.address })) : null,
          job?.state === 'cancelled' ? h(Alert, { key: 'cancelled', tone: 'info' }, t('cancelled', { address: job.address })) : null,
          h(Start, { key: 'start', api, svc, onJob }),
        ]));
}

function PasswordField({ api, value, onChange }) {
  const t = api.i18n.t;
  return h(Stack, null,
    h(Field, { label: t('password'), hint: t('passwordHelp') },
      h(Input, { type: 'password', autoComplete: 'off', spellCheck: false, value, onChange: (e) => onChange(e.target.value) })),
    h('div', null, h(Button, { variant: 'ghost', size: 'sm', icon: 'external-link', type: 'button', onClick: () => void api.ui.openExternalUrl(APP_PASSWORDS) }, t('getPassword'))));
}

function Start({ api, svc, onJob }) {
  const t = api.i18n.t;
  const locale = localeOf(api);
  const [address, setAddress] = useState('');
  const [password, setPassword] = useState('');
  const [found, setFound] = useState(null);
  const [busy, setBusy] = useState(null);                // 'check' | 'start'
  const [error, setError] = useState(null);
  const run = async (what, work) => {
    setBusy(what); setError(null);
    try { await work(); } catch (e) { setError(errorText(t, e)); } finally { setBusy(null); }
  };
  const check = (e) => {
    e?.preventDefault();
    void run('check', async () => setFound(await svc.check(address, password)));
  };
  const start = () => run('start', async () => { const made = await svc.start(address, password); setPassword(''); onJob(made); });
  if (found) {
    return h(Stack, null,
      h('div', null,
        h(Text, { tone: 'muted' }, t('from', { address: address.trim().toLowerCase() })),
        h('div', { style: { fontSize: 22, fontWeight: 600, marginTop: 2 } }, t('found', { messages: count(found.messages, locale), size: size(found.bytes, locale) }))),
      found.allMail ? null : h(Alert, { tone: 'warning' }, t('noAllMail')),
      found.fits
        ? h(Text, { tone: 'muted' }, days(found.bytes) > 1 ? t('slow', { days: days(found.bytes) }) : t('quick'))
        : h(Alert, { tone: 'danger' }, t('noRoom')),
      error ? h(Alert, { tone: 'danger' }, error) : null,
      h('div', { style: { display: 'flex', gap: 8, flexWrap: 'wrap' } },
        h(Button, { variant: 'primary', disabled: !found.fits || !!busy, onClick: () => void start() }, t(busy ? 'starting' : 'start')),
        h(Button, { variant: 'ghost', disabled: !!busy, onClick: () => { setFound(null); setError(null); } }, t('back'))));
  }
  return h('form', { onSubmit: check },
    h(Stack, null,
      h(Field, { label: t('address') },
        h(Input, { type: 'email', autoComplete: 'off', autoCapitalize: 'none', placeholder: 'nom@gmail.com', value: address, onChange: (e) => setAddress(e.target.value) })),
      h(PasswordField, { api, value: password, onChange: setPassword }),
      error ? h(Alert, { tone: 'danger' }, error) : null,
      busy ? h(Text, { tone: 'muted' }, t('checking')) : null,
      h('div', null, h(Button, { variant: 'primary', type: 'submit', disabled: !address.trim() || !password || !!busy }, t('check')))));
}

function Running({ api, svc, job, onJob }) {
  const t = api.i18n.t;
  const locale = localeOf(api);
  const [asking, setAsking] = useState(false);
  const [password, setPassword] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState(null);
  const run = async (work) => {
    setBusy(true); setError(null);
    try { onJob(await work()); } catch (e) { setError(errorText(t, e)); } finally { setBusy(false); }
  };
  const pc = percent(job.doneMessages, job.messages);
  const reason = job.reason ? t(`reason.${job.reason}`) : null;
  return h(Stack, null,
    h('div', null,
      h(Text, { tone: 'muted' }, t('from', { address: job.address })),
      h('div', { style: { fontWeight: 600, marginTop: 2 } }, t(`state.${job.state}`)),
      h('div', { role: 'progressbar', 'aria-valuemin': 0, 'aria-valuemax': 100, 'aria-valuenow': pc, style: { height: 8, borderRadius: 999, background: 'rgba(128,128,128,.2)', overflow: 'hidden', margin: '10px 0 6px' } },
        h('div', { style: { width: `${pc}%`, height: '100%', borderRadius: 999, background: 'var(--color-primary, #2563eb)', transition: 'width .4s' } })),
      h('div', { style: { display: 'flex', justifyContent: 'space-between', gap: 8, flexWrap: 'wrap', fontSize: 13, opacity: 0.75, fontVariantNumeric: 'tabular-nums' } },
        h('span', null, t('progress', { done: count(job.doneMessages, locale), total: count(job.messages, locale) })),
        h('span', null, `${size(job.doneBytes, locale)} / ${size(job.bytes, locale)}`)),
      job.state === 'running' && job.folder ? h('div', { style: { fontSize: 13, opacity: 0.75, marginTop: 4 } }, t('folder', { name: job.folder })) : null),
    job.state === 'paused' ? h(Alert, { tone: 'info' }, [reason, job.until ? t('until', { when: when(job.until, locale) }) : null].filter(Boolean).join(' ')) : null,
    job.state === 'attention' ? h(Alert, { tone: 'warning' }, reason) : null,
    job.state === 'attention' ? h('form', { onSubmit: (e) => { e.preventDefault(); void run(() => svc.resume(password)); } },
      h(Stack, null,
        h(PasswordField, { api, value: password, onChange: setPassword }),
        h('div', null, h(Button, { variant: 'primary', type: 'submit', disabled: !password || busy }, t('resume'))))) : null,
    error ? h(Alert, { tone: 'danger' }, error) : null,
    asking
      ? h(Stack, null,
        h(Text, null, t('cancelAsk')),
        h('div', { style: { display: 'flex', gap: 8, flexWrap: 'wrap' } },
          h(Button, { variant: 'danger', disabled: busy, onClick: () => void run(() => svc.cancel()) }, t('cancelYes')),
          h(Button, { variant: 'ghost', disabled: busy, onClick: () => setAsking(false) }, t('cancelNo'))))
      : h('div', null, h(Button, { variant: 'ghost', onClick: () => setAsking(true) }, t('cancel'))));
}
