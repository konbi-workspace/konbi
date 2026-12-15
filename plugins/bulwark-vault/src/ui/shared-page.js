// Shared vaults: setting one up, waiting to be confirmed, and for its owners the people,
// the collections and what someone who left could open (SPEC 9, M4).
import { ShellBar } from '../lib/shell-header.js';
import { createElement as h, useCallback, useEffect, useState } from 'react';
import { Alert, Badge, Button, Card, Checkbox, Field, Input, ListRow, Loading, Page, Row, Segmented, Select, Switch, Text, Toolbar, ToolbarButton, Icon } from '@plugin-host/ui';
import { ACCEPTED, CONFIRMED, OWNERS_NEEDED, ROLES, confirmedOwners, isOwner, openTo, roleOf } from '../model/shared.js';
import { ITEM_ICONS } from './parts.js';
import { Phrase } from './phrase.js';
import { Secret } from './tools.js';

const column = { display: 'flex', flexDirection: 'column', gap: 12 };
const line = { display: 'flex', flexWrap: 'wrap', alignItems: 'center', gap: 8, padding: '10px 0', borderBottom: '1px solid var(--color-border)' };
const box = { ...column, padding: '12px 14px', margin: '8px 0', borderRadius: 10, border: '1px solid var(--color-border)' };

function Frame({ api, narrow, title, onMenu, children }) {
  return h('section', { 'data-testid': 'vault-shared', style: { display: 'flex', flexDirection: 'column', flex: 1, minWidth: 0, height: '100%' } },
    h(ShellBar, { on: narrow, title, lead: 'menu', onMenu, bar: Toolbar },
      narrow ? h(ToolbarButton, { icon: 'menu-2', label: api.i18n.t('nav.menu'), compact: true, onClick: onMenu }) : null,
      h('div', { style: { padding: '0 8px' } }, h(Text, { weight: 'medium' }, title))),
    h('div', { style: { flex: 1, minHeight: 0, overflowY: 'auto' } }, h(Page, null, children)));
}

function Setup({ api, data, actions, onView }) {
  const t = api.i18n.t;
  const [name, setName] = useState('konbi');
  const [collection, setCollection] = useState(t('setup.firstDefault'));
  const [busy, setBusy] = useState(false);
  const submit = async (e) => {
    e.preventDefault();
    if (!name.trim() || !collection.trim() || busy) return;
    setBusy(true);
    const before = new Set((data.organisations ?? []).map((o) => o.id));
    const next = await actions.shared.create(name.trim(), collection.trim());
    setBusy(false);
    const made = next?.organisations?.find((o) => !before.has(o.id));
    if (made) onView(`manage:${made.id}`);
  };
  return h(Card, { title: t('setup.title') },
    h('form', { onSubmit: submit, style: column, 'data-testid': 'shared-setup' },
      h(Text, { size: 'sm' }, t('setup.intro')),
      h(Field, { label: t('setup.name') }, h(Input, { value: name, 'data-testid': 'setup-name', onChange: (e) => setName(e.target.value) })),
      h(Field, { label: t('setup.first') }, h(Input, { value: collection, 'data-testid': 'setup-collection', onChange: (e) => setCollection(e.target.value) })),
      h(Row, null, h(Button, { type: 'submit', size: 'sm', icon: 'users', busy, disabled: !name.trim() || !collection.trim() || busy }, t('setup.run')))));
}

function Waiting({ api, vault, actions }) {
  const t = api.i18n.t;
  const [phrase, setPhrase] = useState('');
  useEffect(() => { actions.shared.myFingerprint().then(setPhrase, () => {}); }, []);
  return h(Card, { title: t('waiting.title') },
    h('div', { style: column, 'data-testid': 'shared-waiting' },
      h(Text, { size: 'sm' }, t('waiting.intro', { name: vault.name })),
      h(Phrase, { value: phrase }),
      h(Text, { size: 'xs', tone: 'muted' }, t('waiting.hint'))));
}

/** Owner of the whole vault, or a role in each collection. */
function Access({ api, collections, value, onChange, ownerOnly }) {
  const t = api.i18n.t;
  const owner = ownerOnly || value.owner;
  return h('div', { style: column, 'data-testid': 'access' },
    h('div', { style: { display: 'flex', alignItems: 'center', gap: 10 } },
      h(Switch, { checked: owner, disabled: ownerOnly, label: t('role.owner'), onChange: (on) => onChange({ ...value, owner: on }) }),
      h('div', null, h(Text, { size: 'sm' }, t('role.owner')), h(Text, { size: 'xs', tone: 'muted' }, t('role.ownerHint')))),
    owner ? null : collections.map((c) => h('div', { key: c.id, style: { display: 'flex', flexWrap: 'wrap', alignItems: 'center', gap: 10 } },
      h('div', { style: { flex: 1, minWidth: 120 } }, h(Text, { size: 'sm' }, c.name)),
      h(Segmented, { label: c.name, value: value.roles[c.id] ?? 'none', options: ROLES.map((r) => ({ value: r, label: t(`role.${r}`) })), onChange: (r) => onChange({ ...value, roles: { ...value.roles, [c.id]: r } }) }))));
}

const given = (access) => access.owner || Object.values(access.roles).some((r) => r !== 'none');

function ItemList({ api, items, onOpen }) {
  return h('div', { role: 'list' }, items.map((i) => h(ListRow, {
    key: i.id, onClick: () => onOpen(i.id), title: i.name, subtitle: i.login?.username || undefined,
    icon: h('span', { style: { display: 'flex', flex: 'none', color: 'var(--color-warning)' } }, h(Icon, { name: ITEM_ICONS[i.type] ?? 'key', size: 'md' })),
  })));
}

function Member({ api, member, left, self, data, vault, collections, actions, changed, onOpenItem, onRemoved }) {
  const t = api.i18n.t;
  const [panel, setPanel] = useState(null);       // 'confirm' | 'access' | 'remove'
  const [proof, setProof] = useState(null);
  const [access, setAccess] = useState(null);
  const [busy, setBusy] = useState(false);
  const name = member.name || member.email;
  const waits = member.status === ACCEPTED;
  const could = openTo(member, data.items, vault.id);
  const act = async (job) => {
    setBusy(true);
    const done = await job();
    setBusy(false);
    if (done) { setPanel(null); await changed(); }
    return done;
  };
  const open = (which) => {
    setPanel(which);
    if (which === 'confirm') { setProof(null); actions.shared.fingerprintOf(member.userId).then(setProof, () => setPanel(null)); }
    if (which === 'access') {
      setAccess({ owner: isOwner(member), roles: Object.fromEntries(collections.map((c) => [c.id, roleOf((member.collections ?? []).find((a) => a.id === c.id))])) });
    }
  };
  return h('div', { role: 'listitem', 'data-testid': 'member', 'data-email': member.email },
    h('div', { style: line },
      h('div', { style: { flex: 1, minWidth: 160 } }, h(Text, { size: 'sm', weight: 'medium' }, name), h(Text, { size: 'xs', tone: 'muted' }, member.email)),
      left ? h(Badge, { tone: 'danger' }, t('member.left')) : null,
      waits ? h(Badge, { tone: 'warning' }, t('member.waiting')) : h(Badge, { tone: isOwner(member) ? 'primary' : 'neutral' }, t(isOwner(member) ? 'role.owner' : 'role.member')),
      waits && !left ? h(Button, { size: 'sm', icon: 'check', onClick: () => open('confirm') }, t('member.confirm')) : null,
      self ? h(Badge, { tone: 'neutral' }, t('member.you')) : [
        h(ToolbarButton, { key: 'a', icon: 'pencil', label: t('member.access', { name }), compact: true, active: panel === 'access', onClick: () => open('access') }),
        h(ToolbarButton, { key: 'r', icon: 'trash', label: t('member.remove', { name }), compact: true, onClick: () => open('remove') }),
      ]),
    panel === 'confirm' ? h('div', { style: box, 'data-testid': 'confirm-member' },
      h(Text, { size: 'sm' }, t('confirm.intro', { name })),
      h(Phrase, { value: proof?.phrase }),
      h(Alert, { tone: 'warning' }, t('confirm.warning')),
      h(Row, { gap: 2 },
        h(Button, { size: 'sm', icon: 'check', busy, disabled: !proof || busy, onClick: () => void act(() => actions.shared.confirm(vault.id, member, proof.publicKey)) }, t('confirm.run')),
        h(Button, { size: 'sm', variant: 'ghost', onClick: () => setPanel(null) }, t('common.cancel')))) : null,
    panel === 'access' && access ? h('div', { style: box },
      h(Access, { api, collections, value: access, onChange: setAccess }),
      h(Row, { gap: 2 },
        h(Button, { size: 'sm', icon: 'check', busy, disabled: !given(access) || busy, onClick: () => void act(() => actions.shared.setAccess(vault.id, member, access)) }, t('common.save')),
        h(Button, { size: 'sm', variant: 'ghost', onClick: () => setPanel(null) }, t('common.cancel')))) : null,
    panel === 'remove' ? h('div', { style: box, 'data-testid': 'remove-member' },
      h(Text, { size: 'sm' }, t('remove.intro', { name })),
      could.length && member.status === CONFIRMED ? h(Alert, { tone: 'warning' }, t('remove.could', { count: could.length })) : null,
      h(Row, { gap: 2 },
        h(Button, { size: 'sm', variant: 'destructive', icon: 'trash', busy, disabled: busy, onClick: () => void act(async () => {
          const done = await actions.shared.removeMember(vault.id, member.id);
          if (done && member.status === CONFIRMED && could.length) onRemoved({ name, ids: could.map((i) => i.id) });
          return done;
        }) }, t('remove.run')),
        h(Button, { size: 'sm', variant: 'ghost', onClick: () => setPanel(null) }, t('common.cancel')))) : null);
}

function Collections({ api, data, vault, collections, actions, changed }) {
  const t = api.i18n.t;
  const [adding, setAdding] = useState('');
  const [renaming, setRenaming] = useState(null);     // { id, name }
  const [removing, setRemoving] = useState(null);
  const act = async (job) => { const done = await job(); if (done) await changed(); return done; };
  const add = async (e) => { e.preventDefault(); const name = adding.trim(); if (name && (await act(() => actions.shared.saveCollection(vault.id, name)))) setAdding(''); };
  const rename = async (e) => { e.preventDefault(); const name = renaming.name.trim(); if (name && (await act(() => actions.shared.saveCollection(vault.id, name, renaming.id)))) setRenaming(null); };
  return h(Card, { title: t('collections.title') },
    h('div', { style: column, 'data-testid': 'shared-collections' },
      h('div', { role: 'list' }, collections.map((c) => h('div', { key: c.id, role: 'listitem' },
        renaming?.id === c.id
          ? h('form', { onSubmit: rename, style: line },
            h('div', { style: { flex: 1, minWidth: 160 } }, h(Input, { autoFocus: true, value: renaming.name, 'aria-label': t('collections.name'), onChange: (e) => setRenaming({ ...renaming, name: e.target.value }) })),
            h(Button, { type: 'submit', size: 'sm' }, t('common.save')),
            h(Button, { size: 'sm', variant: 'ghost', onClick: () => setRenaming(null) }, t('common.cancel')))
          : h('div', { style: line },
            h('div', { style: { flex: 1, minWidth: 120 } }, h(Text, { size: 'sm' }, c.name)),
            h(Text, { size: 'xs', tone: 'muted' }, t('collections.count', { count: data.items.filter((i) => !i.deletedDate && i.collectionIds?.includes(c.id)).length })),
            h(ToolbarButton, { icon: 'pencil', label: t('collections.rename', { name: c.name }), compact: true, onClick: () => setRenaming({ id: c.id, name: c.name }) }),
            h(ToolbarButton, { icon: 'trash', label: t('collections.delete', { name: c.name }), compact: true, onClick: () => setRemoving(c.id) })),
        removing === c.id ? h('div', { style: box },
          h(Text, { size: 'sm' }, t('collections.deleteQ', { name: c.name })),
          h(Row, { gap: 2 },
            h(Button, { size: 'sm', variant: 'destructive', onClick: async () => { setRemoving(null); await act(() => actions.shared.removeCollection(vault.id, c.id)); } }, t('collections.deleteRun')),
            h(Button, { size: 'sm', variant: 'ghost', onClick: () => setRemoving(null) }, t('common.cancel')))) : null))),
      h('form', { onSubmit: add, style: { display: 'flex', gap: 8, alignItems: 'center' } },
        h('div', { style: { flex: 1 } }, h(Input, { value: adding, placeholder: t('collections.new'), 'aria-label': t('collections.new'), 'data-testid': 'new-collection', onChange: (e) => setAdding(e.target.value) })),
        h(Button, { type: 'submit', size: 'sm', variant: 'secondary', icon: 'plus', disabled: !adding.trim() }, t('collections.add')))));
}

function AddPerson({ api, vault, collections, candidates, without, needOwner, actions, changed }) {
  const t = api.i18n.t;
  const empty = { owner: false, roles: {} };
  const [email, setEmail] = useState('');
  const [access, setAccess] = useState(empty);
  const [busy, setBusy] = useState(false);
  const chosen = { ...access, owner: needOwner || access.owner };
  const submit = async (e) => {
    e.preventDefault();
    if (!email || !given(chosen) || busy) return;
    setBusy(true);
    const done = await actions.shared.invite(vault.id, email, chosen);
    setBusy(false);
    if (done) { setEmail(''); setAccess(empty); await changed(); }
  };
  return h(Card, { title: t('add.title') },
    h('form', { onSubmit: submit, style: column, 'data-testid': 'shared-add' },
      candidates.length ? [
        h(Field, { key: 'who', label: t('add.person') }, h(Select, { block: true, value: email, 'data-testid': 'add-person', onChange: setEmail,
          options: [{ value: '', label: t('add.choose') }, ...candidates.map((p) => ({ value: p.email, label: `${p.name} (${p.email})` }))] })),
        email ? h(Access, { key: 'access', api, collections, value: chosen, onChange: setAccess, ownerOnly: needOwner }) : null,
        h(Row, { key: 'go' }, h(Button, { type: 'submit', size: 'sm', icon: 'plus', busy, disabled: !email || !given(chosen) || busy }, t('add.run'))),
      ] : h(Text, { size: 'sm' }, t('add.nobody')),
      without.length ? h(Text, { size: 'xs', tone: 'muted' }, t('add.without', { names: without.map((p) => p.name).join(', ') })) : null));
}

function Destroy({ api, vault, actions, onView }) {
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
      await actions.shared.destroy(vault.id, master);
      onView('all');
    } catch (failure) {
      setError(t(failure.code === 'integrity' ? 'error.password' : 'sharedDelete.failed'));
      setBusy(false);
    }
  };
  return h(Card, { title: t('sharedDelete.title') },
    h('div', { style: column, 'data-testid': 'shared-delete' },
      h(Text, { size: 'sm' }, t('sharedDelete.intro', { name: vault.name })),
      open ? h('form', { onSubmit: submit, style: column },
        error ? h(Alert, { tone: 'danger' }, error) : null,
        h(Secret, { label: t('locked.password'), value: master, onChange: setMaster, testid: 'shared-delete-master' }),
        h(Checkbox, { checked: sure, onChange: setSure, label: t('sharedDelete.sure') }),
        h(Row, { gap: 2 }, h(Button, { type: 'submit', size: 'sm', variant: 'destructive', icon: 'trash', busy, disabled: !master || !sure || busy }, t('sharedDelete.run')),
          h(Button, { size: 'sm', variant: 'ghost', onClick: () => { setOpen(false); setMaster(''); setSure(false); } }, t('common.cancel'))))
        : h(Row, null, h(Button, { size: 'sm', variant: 'secondary', onClick: () => setOpen(true) }, t('sharedDelete.open')))));
}

function Manage({ api, data, vault, actions, onView, onOpenItem, removed, onRemoved }) {
  const t = api.i18n.t;
  const [state, setState] = useState(null);       // { members, people } | { failed }
  const load = useCallback(async () => {
    try {
      const [members, people] = await Promise.all([actions.shared.members(vault.id), actions.shared.people()]);
      setState({ members, people });
    } catch { setState({ failed: true }); }
  }, [vault.id]);
  useEffect(() => { void load(); }, [load]);
  if (!state) return h(Loading, { label: t('app.loading') });
  if (state.failed) return h(Alert, { tone: 'danger' }, t('manage.failed'));
  const collections = data.collections.filter((c) => c.organizationId === vault.id);
  const gone = new Set(state.people.filter((p) => p.state === 'left' || p.state === 'disabled').map((p) => p.userId));
  const taken = new Set(state.members.map((m) => m.userId));
  const owners = confirmedOwners(state.members);
  const leavers = state.members.filter((m) => gone.has(m.userId));
  const rank = (m) => `${gone.has(m.userId) ? 0 : m.status === ACCEPTED ? 1 : isOwner(m) ? 2 : 3} ${m.name || m.email}`;
  return h('div', { style: { display: 'flex', flexDirection: 'column', gap: 24 } },
    owners < OWNERS_NEEDED ? h(Alert, { tone: 'warning', icon: 'alert-triangle' }, t('manage.secondOwner')) : null,
    leavers.map((m) => {
      const could = openTo(m, data.items, vault.id);
      return h(Card, { key: m.id, title: t('leaver.title', { name: m.name || m.email }) },
        h('div', { style: column, 'data-testid': 'leaver' },
          h(Alert, { tone: 'warning' }, could.length && m.status === CONFIRMED ? t('leaver.could', { count: could.length }) : t('leaver.nothing')),
          m.status === CONFIRMED && could.length ? h(ItemList, { api, items: could, onOpen: onOpenItem }) : null));
    }),
    removed.map((r) => h(Card, { key: r.name, title: t('removed.title', { name: r.name }) },
      h('div', { style: column, 'data-testid': 'removed' },
        h(Text, { size: 'sm' }, t('removed.intro')),
        h(ItemList, { api, items: data.items.filter((i) => r.ids.includes(i.id)), onOpen: onOpenItem })))),
    h(Card, { title: t('members.title') },
      h('div', { role: 'list', 'data-testid': 'shared-members' }, [...state.members].sort((a, b) => rank(a).localeCompare(rank(b))).map((m) => h(Member, {
        key: `${m.id}:${m.status}:${m.type}`, api, member: m, left: gone.has(m.userId), self: m.userId === data.userId, data, vault, collections, actions, changed: load, onOpenItem, onRemoved,
      })))),
    h(AddPerson, { api, vault, collections, needOwner: owners < OWNERS_NEEDED, actions, changed: load,
      candidates: state.people.filter((p) => p.state === 'ready' && !taken.has(p.userId)), without: state.people.filter((p) => p.state === 'none') }),
    h(Collections, { api, data, vault, collections, actions, changed: load }),
    h(Destroy, { api, vault, actions, onView }));
}

export function SharedPage({ api, narrow, data, view, actions, onMenu, onView, onOpenItem, removed, onRemoved }) {
  const t = api.i18n.t;
  const [kind, id] = view.split(':');
  const vault = kind === 'manage' ? data.organisations.find((o) => o.id === id) : kind === 'waiting' ? data.waiting.find((o) => o.id === id) : null;
  let title = t('setup.title');
  let body = h(Setup, { api, data, actions, onView });
  if (kind === 'waiting' && vault) { title = vault.name; body = h(Waiting, { api, vault, actions }); }
  if (kind === 'manage' && vault) { title = t('manage.title', { name: vault.name }); body = h(Manage, { key: vault.id, api, data, vault, actions, onView, onOpenItem, removed, onRemoved }); }
  return h(Frame, { api, narrow, title, onMenu }, body);
}
