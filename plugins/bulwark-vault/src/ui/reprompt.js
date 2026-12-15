// An item marked "ask for the master password again": nothing of it is drawn until the
// password has been typed (a Bitwarden setting that imports keep).
import { createElement as h, useState } from 'react';
import { Button, EmptyState, Row } from '@plugin-host/ui';
import { Secret } from './tools.js';

export function Reprompt({ api, onConfirm, onDone }) {
  const t = api.i18n.t;
  const [master, setMaster] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState(false);
  const submit = async (e) => {
    e.preventDefault();
    if (!master || busy) return;
    setBusy(true); setError(false);
    try { await onConfirm(master); onDone(); } catch { setError(true); setBusy(false); }
  };
  return h('div', { 'data-testid': 'reprompt', style: { display: 'flex', flexDirection: 'column', alignItems: 'center', padding: 24 } },
    h(EmptyState, { compact: true, icon: 'lock', title: t('reprompt.intro') }),
    h('form', { onSubmit: submit, style: { display: 'flex', flexDirection: 'column', gap: 12, width: '100%', maxWidth: 360 } },
      h(Secret, { label: t('locked.password'), value: master, onChange: setMaster, testid: 'reprompt-master', error: error ? t('error.password') : undefined }),
      h(Row, null, h(Button, { type: 'submit', size: 'sm', icon: 'eye', busy, disabled: !master || busy }, t('reprompt.show')))));
}
