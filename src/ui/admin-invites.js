// Invite codes (SPEC 8, M5): one account each, for seven days.
import { createElement as h, useEffect, useState } from 'react';
import { Badge, Button, EmptyState, Field, Input, List, ListRow, Loading, RowAction } from '@plugin-host/ui';
import { MAX_CODE_NOTE } from '../lib/admin-server.js';
import { getApi } from '../lib/host.js';
import { adminPath } from '../lib/route.js';
import { Secret, bar, barText, body, copy, failed, fields, note, useDraft, useRead, when } from './admin-form.js';
import { useSubscription } from './hooks.js';
import { Panel } from './panel.js';
import { tr } from '../lib/i18n.js';

const STATUS = { active: { tone: 'success', text: tr('Active') }, used: { tone: 'neutral', text: tr('Used') }, expired: { tone: 'neutral', text: tr('Expired') }, revoked: { tone: 'warning', text: tr('Revoked') } };

export function InviteList({ server, services, narrow, show }) {
  const store = services.adminCodes;
  const { found, error } = useSubscription(store, store.get);
  useEffect(() => { void store.refresh(); }, [store]);
  const makers = [...new Set((found?.codes ?? []).map((c) => c.by).filter(Boolean))];
  const names = useRead(() => (makers.length ? services.profile.batchGetUsers(makers) : Promise.resolve([])), makers.join(' '));
  const nameOf = (id) => names.value?.find((u) => u.id === id)?.displayName;
  const revoke = async (c) => {
    const sure = await getApi().ui.confirm({ title: tr('Revoke this code?'), message: tr('Nobody can sign up with it any more.'), confirmLabel: tr('Revoke'), danger: true });
    if (sure) await store.run((api) => api.revokeCode(c.id)).catch((err) => failed(tr('The code couldn’t be revoked.'), err));
  };
  const top = bar(barText(tr('A code admits one new account, for seven days.')),
    h(Button, { key: 'new', size: 'sm', variant: 'secondary', icon: 'plus', onClick: () => show(adminPath('new-code')) }, tr('New code')));
  // Said where codes have no use, rather than hidden: an older code may need revoking.
  const closed = server.serverInfo.directRegistrationEnabled === false
    ? h('p', { style: { margin: 0, padding: '10px 16px' } }, note(tr('Signing up by e-mail is off on this server. Where accounts come from a directory, no code is needed.'))) : null;
  const list = () => {
    if (!found) {
      return error ? h(EmptyState, { icon: 'alert-triangle', title: tr('The codes couldn’t be read'), actions: h(Button, { icon: 'refresh', onClick: () => store.refresh() }, tr('Retry')) })
        : h(Loading, { label: tr('Reading the codes') });
    }
    if (!found.codes.length) return h(EmptyState, { icon: 'ticket', title: tr('No invite codes') });
    return h(List, { label: tr('Invite codes') }, found.codes.map((c) => {
      const status = STATUS[c.status];
      return h(ListRow, {
        key: c.id, title: c.code,
        subtitle: [narrow ? status.text : null, c.note, nameOf(c.by) ? tr('by {0}', nameOf(c.by)) : null, c.status === 'active' && c.expiresAt ? tr('until {0}', when(c.expiresAt)) : null].filter(Boolean).join(' · '),
        actions: [
          narrow ? null : h(Badge, { key: 'status', tone: status.tone }, status.text),
          c.status === 'active' ? h(RowAction, { key: 'copy', icon: 'copy', label: tr('Copy {0}', c.code), onClick: () => copy(c.code) }) : null,
          c.status === 'active' ? h(RowAction, { key: 'revoke', icon: 'ban', label: tr('Revoke {0}', c.code), danger: true, onClick: () => revoke(c) }) : null,
        ].filter(Boolean),
      });
    }));
  };
  return h('div', { style: { paddingBottom: 24 } }, top, closed, list(),
    found && found.total > found.codes.length ? h('p', { style: { margin: 0, padding: '10px 16px' } }, note(tr('The first {0} of {1} are shown.', found.codes.length, found.total))) : null);
}

function NewCode({ services }) {
  const { draft, set, busy, run } = useDraft({ note: '' });
  const [made, setMade] = useState(null);
  const create = (e) => {
    e.preventDefault();
    if (busy) return;
    run(async () => { setMade(await services.admin.createCode(draft.note.trim())); void services.adminCodes.refresh(); }, tr('The code couldn’t be created.'));
  };
  if (made) return body(h(Secret, { key: 'code', label: tr('Invite code'), value: made.code, hint: tr('Send it to the person. It works once, for seven days.') }));
  return body(h('form', { key: 'form', onSubmit: create, style: fields },
    h(Field, { label: tr('Note'), hint: tr('Who or what it is for. Optional.') }, h(Input, { value: draft.note, onChange: set('note'), 'aria-label': tr('Note'), maxLength: MAX_CODE_NOTE, autoComplete: 'off', autoFocus: true })),
    h('div', null, h(Button, { type: 'submit', busy, disabled: busy }, tr('Create code')))));
}

export function InvitesPanel({ services, access, narrow, show }) {
  return h(Panel, { title: tr('New code'), narrow, onClose: () => show(adminPath('invites')) },
    access.invites ? h(NewCode, { services }) : h(EmptyState, { icon: 'lock', title: tr('Administrator powers are needed') }));
}
