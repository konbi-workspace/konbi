// Home > Administration > Second factor: who has an authenticator app or a security key, and a
// reset for a lost phone (admin_mfa.py in the stack). For the server's administrators only.
import { createElement as h, useEffect, useState } from 'react';
import { Alert, Badge, Button, ListRow, Loading } from '@plugin-host/ui';
import { adminService, errorText } from '../lib/service.js';
import { Header, Loaded, Note, useLoad } from './parts.js';

function day(api, iso) {
  if (!iso) return '';
  try { return new Intl.DateTimeFormat(api.i18n.getLocale?.() || 'en', { dateStyle: 'medium' }).format(new Date(iso)); } catch { return iso.slice(0, 10); }
}

/** What the person has, in a line: the app (since, last used), the keys. */
export function factorLine(api, p) {
  const t = api.i18n.t;
  const parts = [];
  if (p.app) parts.push(p.app.lastUsed ? t('mfa.appUsed', { since: day(api, p.app.since), used: day(api, p.app.lastUsed) }) : t('mfa.app', { since: day(api, p.app.since) }));
  if (p.keys) parts.push(t('mfa.keys', { count: p.keys }));
  return parts.length ? parts.join(' · ') : t('mfa.none');
}

function Person({ api, svc, p, onChanged }) {
  const t = api.i18n.t;
  const [asking, setAsking] = useState(false);
  const [busy, setBusy] = useState(false);
  const has = !!p.app || p.keys > 0;
  const reset = async () => {
    setBusy(true);
    try { await svc.resetSecondFactor(p.uid); api.toast.success(t('mfa.resetDone', { name: p.name })); setAsking(false); await onChanged(); }
    catch (e) { api.toast.error(errorText(t, e)); }
    finally { setBusy(false); }
  };
  const actions = !has ? h(Badge, { tone: 'warning' }, t('mfa.toSetUp'))
    : asking ? h('div', { style: { display: 'flex', gap: 6, flexWrap: 'wrap', justifyContent: 'flex-end' } },
      h(Button, { variant: 'secondary', size: 'sm', disabled: busy, onClick: () => setAsking(false) }, t('mfa.cancel')),
      h(Button, { variant: 'destructive', size: 'sm', disabled: busy, onClick: reset }, t('mfa.resetConfirm')))
    : h('div', { style: { display: 'flex', gap: 8, alignItems: 'center' } },
      h(Badge, { tone: 'success' }, t('mfa.on')),
      h(Button, { variant: 'secondary', size: 'sm', onClick: () => setAsking(true) }, t('mfa.reset')));
  return h(ListRow, { title: p.name, subtitle: asking ? t('mfa.resetWhat') : factorLine(api, p), icon: has ? 'shield-check' : 'shield', actions });
}

export function SecondFactorsPage({ api }) {
  const t = api.i18n.t;
  const [svc, setSvc] = useState(undefined);
  useEffect(() => { adminService(api).then(setSvc, () => setSvc(null)); }, []);
  if (svc === undefined) return h(Loading, { label: t('loading') });
  if (!svc) return h('div', { style: { padding: 16 } }, h(Alert, { tone: 'warning' }, t('unavailable')));
  return h(List_, { api, svc });
}

function List_({ api, svc }) {
  const t = api.i18n.t;
  const state = useLoad(() => svc.secondFactors(), [svc]);
  return h('div', { style: { display: 'flex', flexDirection: 'column', height: '100%', background: 'var(--color-background)', color: 'var(--color-foreground)' } },
    h(Header, { title: t('mfa.title') }),
    h('div', { style: { flex: 1, minHeight: 0, overflowY: 'auto' } },
      h('div', { style: { maxWidth: 760 } },
        h(Note, null, t('mfa.intro')),
        h(Loaded, { api, state }, (people) => h('div', { role: 'list', 'aria-label': t('mfa.title') },
          people.map((p) => h(Person, { key: p.uid, api, svc, p, onChanged: state.reload })))),
        h(Note, null, t('mfa.passwordOnly')))));
}
