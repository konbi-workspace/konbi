// What a person sees before the vault is open: unlock, or create it the first time
// (SPEC 5.2, 5.3). Nothing of the vault is behind these screens.
import { createElement as h, useState } from 'react';
import { Alert, Button, Checkbox, Field, Icon, Input, ProgressBar, Text } from '@plugin-host/ui';
import { MASTER_MINIMUM, masterProblem, strength } from '../model/password.js';

function Centred({ icon, title, subtitle, children, testid }) {
  return h('div', { 'data-testid': testid, style: { display: 'flex', alignItems: 'center', justifyContent: 'center', minHeight: '100%', padding: 24, boxSizing: 'border-box' } },
    h('div', { style: { width: '100%', maxWidth: 380, display: 'flex', flexDirection: 'column', gap: 16 } },
      h('div', { style: { display: 'flex', flexDirection: 'column', alignItems: 'center', gap: 8, textAlign: 'center' } },
        h('div', { style: { width: 56, height: 56, borderRadius: '50%', display: 'flex', alignItems: 'center', justifyContent: 'center', background: 'var(--color-muted)', color: 'var(--color-muted-foreground)' } },
          h(Icon, { name: icon, size: 'lg' })),
        h('h1', { style: { font: 'inherit', fontSize: 18, fontWeight: 600, margin: 0, color: 'var(--color-foreground)' } }, title),
        subtitle ? h(Text, { tone: 'muted', size: 'sm' }, subtitle) : null),
      children));
}

const message = (t, error) => (error ? t(`error.${error}`) : undefined);
const codeOf = (error) => ({ integrity: 'password', 'weak-kdf': 'weak', unsupported: 'unsupported', argon2: 'argon2', 'second-wrong': 'code' }[error?.code]
  ?? (error?.status === 429 ? 'slow' : error?.status === 403 ? 'refused' : 'unreachable'));

export function UnlockScreen({ api, email, notice, onUnlock }) {
  const t = api.i18n.t;
  const [password, setPassword] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState(null);
  const [step, setStep] = useState(false);          // the authenticator's code is asked for
  const [code, setCode] = useState('');
  const [recovery, setRecovery] = useState(false);
  const [remember, setRemember] = useState(false);
  const ready = !!password && (!step || !!code.trim());
  const submit = async (e) => {
    e.preventDefault();
    if (!ready || busy) return;
    setBusy(true);
    setError(null);
    try {
      await onUnlock(password, step ? { code, recovery, remember } : undefined);
    } catch (failure) {
      if (failure?.code === 'second-step') setStep(true);
      else setError(codeOf(failure));
      setBusy(false);
    }
  };
  return h(Centred, { icon: 'lock', title: t('locked.title'), subtitle: email, testid: 'vault-locked' },
    notice ? h(Alert, { tone: 'info' }, notice) : null,
    h('form', { onSubmit: submit, style: { display: 'flex', flexDirection: 'column', gap: 12 } },
      h(Field, { label: t('locked.password'), error: error === 'code' ? undefined : message(t, error) },
        h(Input, { type: 'password', value: password, autoFocus: true, autoComplete: 'off', 'data-testid': 'master-password', onChange: (e) => setPassword(e.target.value) })),
      step ? [
        h(Field, { key: 'code', label: t(recovery ? 'step.recovery' : 'step.code'), hint: t(recovery ? 'step.recoveryHint' : 'step.codeHint'), error: error === 'code' ? t('error.code') : undefined },
          h(Input, { value: code, autoFocus: true, autoComplete: 'one-time-code', inputMode: recovery ? 'text' : 'numeric', spellCheck: false, 'data-testid': 'step-code', onChange: (e) => setCode(e.target.value) })),
        recovery ? null : h(Checkbox, { key: 'remember', checked: remember, onChange: setRemember, label: t('step.remember') }),
        h(Button, { key: 'other', size: 'sm', variant: 'ghost', onClick: () => { setRecovery(!recovery); setCode(''); setError(null); } }, t(recovery ? 'step.useCode' : 'step.useRecovery')),
      ] : null,
      h(Button, { type: 'submit', icon: 'lock-open', busy, disabled: !ready || busy }, t('locked.unlock'))));
}

export function CreateScreen({ api, email, onCreate }) {
  const t = api.i18n.t;
  const [password, setPassword] = useState('');
  const [again, setAgain] = useState('');
  const [understood, setUnderstood] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState(null);
  const problem = masterProblem(password, again, email);
  const score = strength(password);
  // Say what is wrong once the person has typed enough to judge it.
  const early = password && problem && problem !== 'different' && (problem !== 'short' || again) ? t(`create.${problem}`, { count: MASTER_MINIMUM }) : undefined;
  const submit = async (e) => {
    e.preventDefault();
    if (problem || !understood || busy) return;
    setBusy(true);
    setError(null);
    try {
      await onCreate(password);
    } catch (failure) {
      setError(codeOf(failure));
      setBusy(false);
    }
  };
  return h(Centred, { icon: 'shield-check', title: t('create.title'), subtitle: email, testid: 'vault-create' },
    h(Text, { size: 'sm' }, t('create.intro')),
    h(Alert, { tone: 'warning' }, t('create.warning')),
    error ? h(Alert, { tone: 'danger' }, message(t, error)) : null,
    h('form', { onSubmit: submit, style: { display: 'flex', flexDirection: 'column', gap: 12 } },
      h(Field, { label: t('create.password'), hint: t('create.hint', { count: MASTER_MINIMUM }), error: early },
        h(Input, { type: 'password', value: password, autoFocus: true, autoComplete: 'new-password', 'data-testid': 'new-password', onChange: (e) => setPassword(e.target.value) })),
      password ? h('div', { style: { display: 'flex', flexDirection: 'column', gap: 4 } },
        h(ProgressBar, { value: score / 4, label: t('create.strength') }),
        h(Text, { tone: 'muted', size: 'sm' }, `${t('create.strength')}: ${t(`strength.${score}`)}`)) : null,
      h(Field, { label: t('create.again'), error: again && password !== again ? t('create.different') : undefined },
        h(Input, { type: 'password', value: again, autoComplete: 'new-password', 'data-testid': 'new-password-again', onChange: (e) => setAgain(e.target.value) })),
      h(Checkbox, { checked: understood, onChange: setUnderstood, label: t('create.understood') }),
      h(Button, { type: 'submit', icon: 'lock', busy, disabled: !!problem || !understood || busy }, t('create.submit'))));
}
