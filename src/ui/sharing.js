// An item's place in the shared vaults: where it is, changing its collections, moving a
// personal item in (SPEC 9, M4).
import { createElement as h, useState } from 'react';
import { Alert, Button, Checkbox, Row, Text } from '@plugin-host/ui';
import { writable } from '../model/shared.js';

const panel = { display: 'flex', flexDirection: 'column', gap: 10, padding: '12px 14px', borderRadius: 10, border: '1px solid var(--color-border)' };

/** Checkboxes for collections of one shared vault at a time. */
export function PickCollections({ data, choices, value, onChange }) {
  const vaults = (data.organisations ?? []).filter((o) => choices.some((c) => c.organizationId === o.id));
  const toggle = (collection, on) => {
    const same = value.filter((id) => choices.find((c) => c.id === id)?.organizationId === collection.organizationId);
    onChange(on ? [...same, collection.id] : same.filter((id) => id !== collection.id));
  };
  return vaults.map((o) => h('div', { key: o.id, role: 'group', 'aria-label': o.name, style: { display: 'flex', flexDirection: 'column', gap: 8 } },
    vaults.length > 1 ? h(Text, { size: 'xs', tone: 'muted', weight: 'semibold' }, o.name) : null,
    choices.filter((c) => c.organizationId === o.id).map((c) => h(Checkbox, { key: c.id, checked: value.includes(c.id), onChange: (on) => toggle(c, on), label: c.name }))));
}

export function ItemSharing({ api, item, data, actions }) {
  const t = api.i18n.t;
  const [open, setOpen] = useState(false);
  const [chosen, setChosen] = useState([]);
  const [busy, setBusy] = useState(false);
  const shared = !!item.organizationId;
  const choices = writable(data).filter((c) => !shared || c.organizationId === item.organizationId);
  const may = item.editable && !item.deletedDate && choices.length > 0;
  if (!shared && !may) return null;
  const vault = (data.organisations ?? []).find((o) => o.id === item.organizationId);
  const inside = (data.collections ?? []).filter((c) => (item.collectionIds ?? []).includes(c.id));
  const start = () => { setChosen((item.collectionIds ?? []).filter((id) => choices.some((c) => c.id === id))); setOpen(true); };
  const submit = async (e) => {
    e.preventDefault();
    if (!chosen.length || busy) return;
    setBusy(true);
    const organizationId = choices.find((c) => c.id === chosen[0]).organizationId;
    // Collections this person can't change stay as they are.
    const kept = (item.collectionIds ?? []).filter((id) => !choices.some((c) => c.id === id));
    const done = shared ? await actions.shared.setCollections(item, [...kept, ...chosen]) : await actions.shared.move(item, organizationId, chosen);
    setBusy(false);
    if (done) setOpen(false);
  };
  return h('div', { 'data-testid': 'item-sharing', style: { display: 'flex', flexDirection: 'column', gap: 8 } },
    shared ? h(Text, { tone: 'muted', size: 'xs', weight: 'semibold' }, t('shared.title')) : null,
    shared ? h('div', { style: panel },
      h(Text, { size: 'sm' }, vault?.name ?? ''),
      h(Text, { size: 'xs', tone: 'muted' }, inside.length ? inside.map((c) => c.name).join(', ') : t('shared.noCollection'))) : null,
    open ? h('form', { onSubmit: submit, style: panel, 'data-testid': shared ? 'change-collections' : 'move-item' },
      shared ? null : h(Alert, { tone: 'info' }, t('move.warning')),
      h(PickCollections, { data, choices, value: chosen, onChange: setChosen }),
      h(Row, { gap: 2 },
        h(Button, { type: 'submit', size: 'sm', icon: 'check', busy, disabled: !chosen.length || busy }, t(shared ? 'common.save' : 'move.run')),
        h(Button, { size: 'sm', variant: 'ghost', disabled: busy, onClick: () => setOpen(false) }, t('common.cancel'))))
      : may ? h(Row, null, h(Button, { size: 'sm', variant: 'secondary', icon: shared ? 'folder' : 'users', onClick: start }, t(shared ? 'shared.change' : 'move.open'))) : null);
}
