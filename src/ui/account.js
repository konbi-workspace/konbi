// The account itself: master password, two-step sign-in, the address it is under, the
// person's phrase and deleting the vault (SPEC 9, M5). Each change asks for the master
// password again.
import { ShellBar } from '../lib/shell-header.js';
import { createElement as h, useCallback, useEffect, useState } from 'react';
import { Alert, Button, Card, Checkbox, Field, Input, Loading, Page, Row, Select, Text, Toolbar, ToolbarButton } from '@plugin-host/ui';
import { MASTER_MINIMUM, masterProblem } from '../model/password.js';
import { copy } from './parts.js';
import { Phrase } from './phrase.js';
import { Secret } from './tools.js';

const column = { display: 'flex', flexDirection: 'column', gap: 12 };
const code = { fontFamily: 'var(--font-mono, monospace)', fontSize: 16, lineHeight: 1.7, padding: '10px 14px', borderRadius: 8, background: 'color-mix(in srgb, var(--color-muted) 60%, transparent)', wordBreak: 'break-word' };
export const ROUNDS = Object.freeze([600000, 1000000, 2000000]);
const grouped = (key) => key.match(/.{1,4}/g).join(' ');

/** A form that runs one job and says what went wrong with it. */
function useJob(t) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState(null);
  const run = async (job, failed) => {
    setBusy(true); setError(null);
    try {
      return await job();
    } catch (failure) {
      setError(t(failure.code === 'integrity' ? 'error.password' : failure.code === 'second-wrong' ? 'error.code' : failed));
      return undefined;
    } finally { setBusy(false); }
  };
  return { busy, error, run, clear: () => setError(null) };
}

function MasterPassword({ api, info, actions }) {
  const t = api.i18n.t;
  const [current, setCurrent] = useState('');
  const [next, setNext] = useState('');
  const [again, setAgain] = useState('');
  const [rounds, setRounds] = useState(info.iterations);
  const job = useJob(t);
  const problem = next || again ? masterProblem(next, again, info.email) : null;
  const changed = (!!next && !problem) || (!next && !again && rounds !== info.iterations);
  const submit = async (e) => {
    e.preventDefault();
    if (!current || !changed || job.busy) return;
    await job.run(() => actions.account.changePassword(current, next, rounds), 'password.failed');
  };
  const options = [...new Set([...ROUNDS, info.iterations])].sort((a, b) => a - b);
  return h(Card, { title: t('password.title') },
    h('form', { onSubmit: submit, style: column, 'data-testid': 'account-password' },
      h(Text, { size: 'sm' }, t('password.intro')),
      job.error ? h(Alert, { tone: 'danger' }, job.error) : null,
      h(Secret, { label: t('password.current'), value: current, onChange: setCurrent, testid: 'password-current' }),
      h(Secret, { label: t('password.new'), value: next, onChange: setNext, testid: 'password-new', autoComplete: 'new-password',
        hint: t('password.keep', { count: MASTER_MINIMUM }), error: next && problem && problem !== 'different' && (problem !== 'short' || again) ? t(`create.${problem}`, { count: MASTER_MINIMUM }) : undefined }),
      h(Secret, { label: t('create.again'), value: again, onChange: setAgain, testid: 'password-again', autoComplete: 'new-password', error: again && next !== again ? t('create.different') : undefined }),
      h(Field, { label: t('password.rounds'), hint: t('password.roundsHint') },
        h(Select, { block: true, value: String(rounds), 'data-testid': 'password-rounds', onChange: (v) => setRounds(Number(v)),
          options: options.map((n) => ({ value: String(n), label: new Intl.NumberFormat(api.i18n.getLocale?.()).format(n) })) })),
      h(Row, null, h(Button, { type: 'submit', size: 'sm', icon: 'check', busy: job.busy, disabled: !current || !changed || job.busy }, t('password.run')))));
}

function TwoStep({ api, info, actions, reload }) {
  const t = api.i18n.t;
  const [open, setOpen] = useState(null);           // 'on' | 'off' | 'recovery'
  const [master, setMaster] = useState('');
  const [prepared, setPrepared] = useState(null);
  const [typed, setTyped] = useState('');
  const [recovery, setRecovery] = useState('');
  const job = useJob(t);
  const reset = () => { setOpen(null); setMaster(''); setPrepared(null); setTyped(''); setRecovery(''); job.clear(); };
  const start = (what) => { reset(); setOpen(what); };
  const submit = async (e) => {
    e.preventDefault();
    if (job.busy) return;
    await job.run(async () => {
      if (open === 'off') { await actions.account.disableTwoStep(master); reset(); await reload(); }
      else if (open === 'recovery') { setRecovery(await actions.account.recoveryCode(master)); setMaster(''); }
      else if (!prepared) { setPrepared(await actions.account.prepareTwoStep(master)); setMaster(''); }
      else { const found = await actions.account.enableTwoStep(prepared, typed); setPrepared(null); setTyped(''); setRecovery(found); await reload(); }
    }, 'step.failed');
  };
  const cancel = h(Button, { size: 'sm', variant: 'ghost', onClick: reset }, t('common.cancel'));
  const link = prepared ? `otpauth://totp/${encodeURIComponent(`konbi Vault:${info.email}`)}?secret=${prepared.key}&issuer=${encodeURIComponent('konbi Vault')}` : '';
  let body;
  if (recovery) {
    body = h('div', { style: column, 'data-testid': 'step-recovery' },
      h(Alert, { tone: 'warning', icon: 'alert-triangle' }, t('step.keepRecovery')),
      h('div', { style: code }, grouped(recovery.replace(/\s+/g, ''))),
      h(Row, { gap: 2 }, h(Button, { size: 'sm', variant: 'secondary', icon: 'copy', onClick: () => void copy(api, recovery, { secret: true }) }, t('step.copy')), h(Button, { size: 'sm', onClick: reset }, t('step.written'))));
  } else if (prepared) {
    body = h('form', { onSubmit: submit, style: column },
      job.error ? h(Alert, { tone: 'danger' }, job.error) : null,
      h(Text, { size: 'sm' }, t('step.add')),
      h('div', { style: code, 'data-testid': 'step-key' }, grouped(prepared.key)),
      h(Row, { gap: 2 }, h(Button, { size: 'sm', variant: 'secondary', icon: 'copy', onClick: () => void copy(api, prepared.key, { secret: true }) }, t('step.copy')),
        h(Button, { size: 'sm', variant: 'ghost', icon: 'link', onClick: () => void copy(api, link, { secret: true }) }, t('step.copyLink'))),
      h(Alert, { tone: 'info' }, t('step.elsewhere')),
      h(Field, { label: t('step.code'), hint: t('step.codeHint') }, h(Input, { value: typed, inputMode: 'numeric', autoComplete: 'one-time-code', 'data-testid': 'step-first', onChange: (e) => setTyped(e.target.value) })),
      h(Row, { gap: 2 }, h(Button, { type: 'submit', size: 'sm', icon: 'check', busy: job.busy, disabled: !typed.trim() || job.busy }, t('step.confirm')), cancel));
  } else if (open) {
    body = h('form', { onSubmit: submit, style: column },
      job.error ? h(Alert, { tone: 'danger' }, job.error) : null,
      h(Secret, { label: t('locked.password'), value: master, onChange: setMaster, testid: 'step-master' }),
      h(Row, { gap: 2 }, h(Button, { type: 'submit', size: 'sm', variant: open === 'off' ? 'destructive' : 'primary', busy: job.busy, disabled: !master || job.busy }, t(open === 'on' ? 'step.next' : open === 'off' ? 'step.off' : 'step.show')), cancel));
  } else {
    body = h(Row, { gap: 2 }, info.twoStep
      ? [h(Button, { key: 'r', size: 'sm', variant: 'secondary', onClick: () => start('recovery') }, t('step.show')), h(Button, { key: 'o', size: 'sm', variant: 'secondary', onClick: () => start('off') }, t('step.turnOff'))]
      : h(Button, { size: 'sm', variant: 'secondary', icon: 'shield-check', onClick: () => start('on') }, t('step.turnOn')));
  }
  return h(Card, { title: t('step.title') },
    h('div', { style: column, 'data-testid': 'account-step' },
      h(Text, { size: 'sm' }, t(info.twoStep ? 'step.isOn' : 'step.isOff')),
      body));
}

/** Shown only when the konbi address is no longer the one the vault is under. */
function Address({ api, info, actions }) {
  const t = api.i18n.t;
  const [master, setMaster] = useState('');
  const job = useJob(t);
  const submit = async (e) => {
    e.preventDefault();
    if (master && !job.busy) await job.run(() => actions.account.changeAddress(master), 'address.failed');
  };
  return h(Card, { title: t('address.title') },
    h('form', { onSubmit: submit, style: column, 'data-testid': 'account-address' },
      h(Text, { size: 'sm' }, t('address.intro', { now: info.address, was: info.email })),
      job.error ? h(Alert, { tone: 'danger' }, job.error) : null,
      h(Secret, { label: t('locked.password'), value: master, onChange: setMaster, testid: 'address-master' }),
      h(Row, null, h(Button, { type: 'submit', size: 'sm', icon: 'check', busy: job.busy, disabled: !master || job.busy }, t('address.run')))));
}

function Delete({ api, actions }) {
  const t = api.i18n.t;
  const [open, setOpen] = useState(false);
  const [master, setMaster] = useState('');
  const [sure, setSure] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState(null);
  const submit = async (e) => {
    e.preventDefault();
    if (!master || !sure || busy) return;
    setBusy(true); setError(null);
    try {
      await actions.destroy(master);
    } catch (failure) {
      setError(t(failure.code === 'integrity' ? 'error.password' : /last owner/i.test(failure.message) ? 'delete.lastOwner' : 'delete.failed'));
      setBusy(false);
    }
  };
  return h(Card, { title: t('delete.title') },
    h('div', { style: column, 'data-testid': 'tool-delete' },
      h(Text, { size: 'sm' }, t('delete.intro')),
      open ? h('form', { onSubmit: submit, style: column },
        error ? h(Alert, { tone: 'danger' }, error) : null,
        h(Secret, { label: t('locked.password'), value: master, onChange: setMaster, testid: 'delete-master' }),
        h(Checkbox, { checked: sure, onChange: setSure, label: t('delete.sure') }),
        h(Row, { gap: 2 }, h(Button, { type: 'submit', size: 'sm', variant: 'destructive', icon: 'trash', busy, disabled: !master || !sure || busy }, t('delete.run')), h(Button, { size: 'sm', variant: 'ghost', onClick: () => { setOpen(false); setMaster(''); setSure(false); } }, t('common.cancel'))))
        : h(Row, null, h(Button, { size: 'sm', variant: 'secondary', onClick: () => setOpen(true) }, t('delete.open')))));
}

function MyPhrase({ api, actions }) {
  const t = api.i18n.t;
  const [phrase, setPhrase] = useState('');
  useEffect(() => { actions.shared.myFingerprint().then(setPhrase, () => {}); }, []);
  return h(Card, { title: t('phrase.title') },
    h('div', { style: column, 'data-testid': 'tool-phrase' }, h(Text, { size: 'sm' }, t('phrase.intro')), h(Phrase, { value: phrase })));
}

export function Account({ api, narrow, data, actions, onMenu }) {
  const t = api.i18n.t;
  const [info, setInfo] = useState(null);           // null while loading, false if it failed
  const load = useCallback(() => actions.account.info().then(setInfo, () => setInfo(false)), []);
  useEffect(() => { void load(); }, [load]);
  return h('section', { 'data-testid': 'vault-account', style: { display: 'flex', flexDirection: 'column', flex: 1, minWidth: 0, height: '100%' } },
    h(ShellBar, { on: narrow, title: t('nav.account'), lead: 'menu', onMenu, bar: Toolbar },
      narrow ? h(ToolbarButton, { icon: 'menu-2', label: t('nav.menu'), compact: true, onClick: onMenu }) : null,
      h('div', { style: { padding: '0 8px' } }, h(Text, { weight: 'medium' }, t('nav.account')))),
    h('div', { style: { flex: 1, minHeight: 0, overflowY: 'auto' } },
      h(Page, null,
        info === null ? h(Loading, { label: t('app.loading') }) : null,
        info === false ? h(Alert, { tone: 'danger' }, t('account.failed')) : null,
        info && info.address !== info.email ? h(Address, { api, info, actions }) : null,
        info ? h(MasterPassword, { api, info, actions }) : null,
        info ? h(TwoStep, { api, info, actions, reload: load }) : null,
        data.organisations?.length ? h(MyPhrase, { api, actions }) : null,
        h(Delete, { api, actions }))));
}
