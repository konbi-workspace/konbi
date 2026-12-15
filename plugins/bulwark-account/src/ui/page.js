// The Password page in Settings.
import { createElement as h, useEffect, useState } from 'react';
import { Alert, Button, Field, Input, Loading, Stack, Text } from '@plugin-host/ui';
import { accountService, errorText } from '../lib/service.js';

export function PasswordPage({ api }) {
  const t = api.i18n.t;
  const [svc, setSvc] = useState(undefined);
  const [f, setF] = useState({ current: '', next: '', again: '' });
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState(null);                // {tone, text}
  useEffect(() => { accountService(api).then(setSvc, () => setSvc(null)); }, []);
  if (svc === undefined) return h(Loading, null);
  if (!svc) return h('div', { style: { padding: 16 } }, h(Alert, { tone: 'warning' }, t('unavailable')));
  const set = (c) => { setF({ ...f, ...c }); setMsg(null); };
  const ready = f.current && f.next.length >= 10 && f.again;
  const save = async (e) => {
    e?.preventDefault();
    if (f.next !== f.again) return setMsg({ tone: 'danger', text: t('mismatch') });
    setBusy(true);
    try { await svc.changePassword(f.current, f.next); setF({ current: '', next: '', again: '' }); setMsg({ tone: 'success', text: t('done') }); }
    catch (err) { setMsg({ tone: 'danger', text: errorText(t, err) }); }
    finally { setBusy(false); }
  };
  return h('form', { onSubmit: save, style: { maxWidth: 480, padding: '16px 4px' } },
    h(Stack, null,
      h('h2', { style: { font: 'inherit', fontWeight: 600, fontSize: 18, margin: 0 } }, t('title')),
      h(Text, { tone: 'muted' }, t('intro')),
      h(Field, { label: t('current') }, h(Input, { type: 'password', autoComplete: 'current-password', value: f.current, onChange: (e) => set({ current: e.target.value }) })),
      h(Field, { label: t('new'), hint: t('newHelp') }, h(Input, { type: 'password', autoComplete: 'new-password', value: f.next, onChange: (e) => set({ next: e.target.value }) })),
      h(Field, { label: t('again') }, h(Input, { type: 'password', autoComplete: 'new-password', value: f.again, onChange: (e) => set({ again: e.target.value }) })),
      msg ? h(Alert, { tone: msg.tone }, msg.text) : null,
      h('div', null, h(Button, { variant: 'primary', type: 'submit', disabled: !ready || busy }, busy ? t('saving') : t('save')))));
}
