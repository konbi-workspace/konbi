// The unlocked vault: menu, list, and the selected item beside it, as Mail shows the open
// email (SPEC 8).
import { ShellBar } from '../lib/shell-header.js';
import { createElement as h, useEffect, useRef, useState } from 'react';
import { Alert, Button, EmptyState, ListRow, Icon, SearchInput, Text, Toolbar, ToolbarButton, ToolbarSpacer } from '@plugin-host/ui';
import { TYPES } from '../model/items.js';
import { counts, shown, subtitle } from '../model/list.js';
import { ITEM_ICONS, Menu, inputStyle } from './parts.js';
import { Sidebar } from './shell.js';
import { ItemView } from './item-view.js';
import { ItemEdit, blank } from './item-edit.js';
import { Tools } from './tools.js';
import { Account } from './account.js';
import { Reprompt } from './reprompt.js';
import { SharedPage } from './shared-page.js';
import { ItemSharing } from './sharing.js';
import { writable } from '../model/shared.js';

const LIST_WIDTH = 340;
const NEW = [['login', 'key'], ['card', 'credit-card'], ['identity', 'user'], ['note', 'file-text']];

function Confirm({ text, yes, no, onYes, onNo }) {
  return h('div', { role: 'alertdialog', 'aria-label': text, 'data-testid': 'confirm', style: { display: 'flex', flexWrap: 'wrap', alignItems: 'center', gap: 8, padding: '10px 16px', background: 'color-mix(in srgb, var(--color-destructive) 10%, transparent)', borderBottom: '1px solid var(--color-border)' } },
    h('div', { style: { flex: 1, minWidth: 180 } }, h(Text, { size: 'sm' }, text)),
    h(Button, { size: 'sm', variant: 'destructive', onClick: onYes }, yes),
    h(Button, { size: 'sm', variant: 'ghost', onClick: onNo }, no));
}

export function OpenVault({ api, narrow, data, actions, settings, onLock }) {
  const t = api.i18n.t;
  const [view, setView] = useState('all');
  const [query, setQuery] = useState('');
  const [selected, setSelected] = useState(null);
  const [approved, setApproved] = useState(null);     // the item whose master password question was answered
  const [editing, setEditing] = useState(null);       // the item being changed, or a new one
  const [menu, setMenu] = useState(false);
  const [confirm, setConfirm] = useState(null);       // 'item' | 'folder'
  const [renaming, setRenaming] = useState(null);
  const conflict = useRef(null);                      // an item the server changed meanwhile
  const [removed, setRemoved] = useState([]);         // who was taken off a shared vault, and what they could open

  const folder = view.startsWith('folder:') ? data.folders.find((f) => f.id === view.slice(7)) : null;
  const list = shown(data.items, view, query, api.i18n.getLocale?.());
  const item = data.items.find((i) => i.id === selected) ?? null;
  const folderCounts = {};
  for (const i of data.items) if (!i.deletedDate && i.folderId) folderCounts[i.folderId] = (folderCounts[i.folderId] ?? 0) + 1;
  const organisations = data.organisations ?? [];
  const collections = data.collections ?? [];
  const [kind, of] = view.split(':');
  const targets = writable(data);
  const here = kind === 'col' ? targets.find((c) => c.id === of) : kind === 'org' ? targets.find((c) => c.organizationId === of) : null;
  const known = kind === 'folder' ? !!folder : kind === 'org' || kind === 'manage' ? organisations.some((o) => o.id === of)
    : kind === 'col' ? collections.some((c) => c.id === of) : kind === 'waiting' ? (data.waiting ?? []).some((o) => o.id === of)
      : kind !== 'setup' || (!organisations.length && !!data.creator);
  // A folder or a shared vault removed elsewhere: back to everything. (A confirmation ends the waiting.)
  useEffect(() => { if (!known) setView('all'); }, [known]);
  const tallies = counts(data.items);
  for (const o of organisations) tallies[`org:${o.id}`] = data.items.filter((i) => !i.deletedDate && i.organizationId === o.id).length;
  for (const c of collections) tallies[`col:${c.id}`] = data.items.filter((i) => !i.deletedDate && (i.collectionIds ?? []).includes(c.id)).length;

  const go = (next) => { setView(next); setApproved(null); setSelected(null); setEditing(null); setConfirm(null); setRenaming(null); setMenu(false); };
  const choose = (id) => { if (id !== selected) setApproved(null); setSelected(id); setEditing(null); setConfirm(null); };
  const create = (type) => {
    setSelected(null); setConfirm(null);
    const shared = here ? { organizationId: here.organizationId, collectionIds: [here.id] } : {};
    setEditing({ ...blank(TYPES[type], folder?.id ?? null), ...shared });
  };

  const save = async (next) => {
    const latest = conflict.current === next.id ? data.items.find((i) => i.id === next.id) : null;
    const result = await actions.save(latest ? { ...next, raw: latest.raw, revisionDate: latest.revisionDate } : next);
    if (result.conflict) conflict.current = next.id;
    if (!result.ok) return false;
    conflict.current = null;
    setEditing(null);
    setSelected(result.id);
    return true;
  };

  const listColumn = h('section', {
    'aria-label': t('list.label'), 'data-testid': 'vault-list',
    style: { display: 'flex', flexDirection: 'column', minWidth: 0, height: '100%', ...(narrow ? { flex: 1 } : { flex: `0 0 ${LIST_WIDTH}px`, width: LIST_WIDTH, borderInlineEnd: '1px solid var(--color-border)' }) },
  },
  h(ShellBar, { on: narrow, title: t('page.title'), lead: 'menu', onMenu: () => setMenu(true), bar: Toolbar, actions: [
    h('div', { style: { flex: 1, minWidth: 0, display: 'flex' } }, h(SearchInput, { value: query, onChange: setQuery, placeholder: t('list.search'), className: 'w-full' })),
    folder ? h(Menu, { icon: 'dots', label: t('folder.actions'), testid: 'folder-menu', items: [
      { id: 'rename', label: t('folder.rename'), icon: 'pencil', onSelect: () => setRenaming(folder.name) },
      { id: 'delete', label: t('folder.delete'), icon: 'trash', onSelect: () => setConfirm('folder') },
    ] }) : null,
    view === 'trash' || ((kind === 'org' || kind === 'col') && !here) ? null : h(Menu, { icon: 'plus', label: t('list.new'), testid: 'new-menu', items: NEW.map(([type, icon]) => ({ id: type, icon, label: t(`new.${type}`), onSelect: () => create(type) })) })] },
    narrow ? h(ToolbarButton, { icon: 'menu-2', label: t('nav.menu'), compact: true, onClick: () => setMenu(true) }) : null,
    h('div', { style: { flex: 1, minWidth: 0, display: 'flex' } }, h(SearchInput, { value: query, onChange: setQuery, placeholder: t('list.search'), className: 'w-full' })),
    folder ? h(Menu, { icon: 'dots', label: t('folder.actions'), testid: 'folder-menu', items: [
      { id: 'rename', label: t('folder.rename'), icon: 'pencil', onSelect: () => setRenaming(folder.name) },
      { id: 'delete', label: t('folder.delete'), icon: 'trash', onSelect: () => setConfirm('folder') },
    ] }) : null,
    view === 'trash' || ((kind === 'org' || kind === 'col') && !here) ? null : h(Menu, { icon: 'plus', label: t('list.new'), testid: 'new-menu', items: NEW.map(([type, icon]) => ({ id: type, icon, label: t(`new.${type}`), onSelect: () => create(type) })) })),
  folder && renaming !== null ? h('form', {
    onSubmit: (e) => { e.preventDefault(); const name = renaming.trim(); setRenaming(null); if (name && name !== folder.name) void actions.saveFolder(name, folder.id); },
    style: { padding: '8px 12px', borderBottom: '1px solid var(--color-border)' },
  }, h('input', { autoFocus: true, value: renaming, 'aria-label': t('folder.name'), 'data-testid': 'rename-folder', style: inputStyle, onChange: (e) => setRenaming(e.target.value), onKeyDown: (e) => { if (e.key === 'Escape') setRenaming(null); } })) : null,
  folder && confirm === 'folder' ? h(Confirm, {
    text: t('folder.deleteQ', { name: folder.name }), yes: t('folder.delete'), no: t('common.cancel'), onNo: () => setConfirm(null),
    onYes: () => { setConfirm(null); void actions.removeFolder(folder.id); },
  }) : null,
  h('div', { role: 'list', style: { flex: 1, overflowY: 'auto' } },
    list.map((i) => h(ListRow, {
      key: i.id, selected: i.id === selected, onClick: () => choose(i.id),
      // The kit reads a text icon as a file name: hand it the drawn icon.
      icon: h('span', { style: { display: 'flex', flex: 'none', color: 'var(--color-muted-foreground)' } },
        h(Icon, { name: i.unreadable ? 'alert-triangle' : ITEM_ICONS[i.type] ?? 'key', size: 'md' })),
      title: h('span', { style: { display: 'flex', alignItems: 'center', gap: 6, minWidth: 0 } },
        h('span', { style: { overflow: 'hidden', textOverflow: 'ellipsis' } }, i.unreadable ? t('list.unreadable') : i.name),
        i.organizationId ? h('span', { style: { color: 'var(--color-muted-foreground)', display: 'flex', flex: 'none' }, title: t('shared.title') }, h(Icon, { name: 'users', size: 'xs' })) : null,
        i.favorite ? h('span', { style: { color: 'var(--color-warning)', display: 'flex', flex: 'none' }, title: t('view.favourites') }, h(Icon, { name: 'star', size: 'xs' })) : null),
      subtitle: subtitle(i) || t(`type.${i.type}`),
    })),
    list.length ? null : h(EmptyState, {
      compact: true, icon: query ? 'search' : view === 'trash' ? 'trash' : 'lock',
      title: t(query ? 'list.noMatch' : view === 'trash' ? 'list.trashEmpty' : 'list.empty'),
    })));

  const close = () => { setApproved(null); setSelected(null); setEditing(null); setConfirm(null); };
  const back = narrow ? h(ToolbarButton, { icon: 'arrow-left', label: t('common.back'), compact: true, onClick: close }) : null;
  const title = (text) => h('div', { 'data-testid': 'pane-title', style: { flex: '0 1 auto', minWidth: 40, overflow: 'hidden', whiteSpace: 'nowrap' } }, h(Text, { weight: 'medium', truncate: true }, text));
  let bar = null;
  let body = null;
  if (editing) {
    bar = h(ShellBar, { on: narrow, title: editing.id ? editing.name : t(`new.${NEW.find(([type]) => TYPES[type] === editing.type)[0]}`), lead: 'back', onBack: () => setEditing(null), bar: Toolbar }, back, title(editing.id ? editing.name : t(`new.${NEW.find(([type]) => TYPES[type] === editing.type)[0]}`)), h(ToolbarSpacer, null),
      h(ToolbarButton, { icon: 'x', label: t('common.cancel'), compact: true, onClick: () => setEditing(null) }));
    body = h(ItemEdit, { key: editing.id ?? `new-${editing.type}`, api, item: editing, folders: data.folders, data, generatorDefaults: settings.generator, onSave: save, onCancel: () => setEditing(null) });
  } else if (item && item.reprompt === 1 && approved !== item.id) {
    // Bitwarden's "ask for the master password again": nothing of the item before the answer.
    bar = h(ShellBar, { on: narrow, title: item.name, lead: 'back', onBack: close, bar: Toolbar }, back, title(item.name), h(ToolbarSpacer, null),
      narrow ? null : h(ToolbarButton, { icon: 'x', label: t('common.close'), compact: true, onClick: close }));
    body = h(Reprompt, { key: item.id, api, onConfirm: actions.checkMaster, onDone: () => setApproved(item.id) });
  } else if (item) {
    const trashed = !!item.deletedDate;
    const fixed = item.raw?.edit === false;           // shared with this person to read only
    bar = h(ShellBar, { on: narrow, title: item.unreadable ? t('list.unreadable') : item.name, lead: 'back', onBack: close, bar: Toolbar, actions: [
      fixed ? null : trashed ? [
        h(ToolbarButton, { key: 'restore', icon: 'restore', label: t('item.restore'), onClick: () => void actions.restore(item.id) }),
        h(ToolbarButton, { key: 'remove', icon: 'trash-x', label: t('item.deleteForever'), compact: true, danger: true, onClick: () => setConfirm('item') }),
      ] : [
        item.editable ? h(ToolbarButton, { key: 'star', icon: item.favorite ? 'star-filled' : 'star', label: t(item.favorite ? 'item.unfavourite' : 'item.favourite'), compact: true, active: item.favorite, onClick: () => void actions.save({ ...item, favorite: !item.favorite }) }) : null,
        item.editable ? h(ToolbarButton, { key: 'edit', icon: 'pencil', label: t('item.edit'), onClick: () => setEditing(item) }) : null,
        h(ToolbarButton, { key: 'trash', icon: 'trash', label: t('item.trash'), compact: true, onClick: async () => { if (await actions.trash(item.id)) close(); } }),
      ],
      narrow ? null : h(ToolbarButton, { icon: 'x', label: t('common.close'), compact: true, onClick: close })] }, back, title(item.unreadable ? t('list.unreadable') : item.name), h(ToolbarSpacer, null),
      fixed ? null : trashed ? [
        h(ToolbarButton, { key: 'restore', icon: 'restore', label: t('item.restore'), onClick: () => void actions.restore(item.id) }),
        h(ToolbarButton, { key: 'remove', icon: 'trash-x', label: t('item.deleteForever'), compact: true, danger: true, onClick: () => setConfirm('item') }),
      ] : [
        item.editable ? h(ToolbarButton, { key: 'star', icon: item.favorite ? 'star-filled' : 'star', label: t(item.favorite ? 'item.unfavourite' : 'item.favourite'), compact: true, active: item.favorite, onClick: () => void actions.save({ ...item, favorite: !item.favorite }) }) : null,
        item.editable ? h(ToolbarButton, { key: 'edit', icon: 'pencil', label: t('item.edit'), onClick: () => setEditing(item) }) : null,
        h(ToolbarButton, { key: 'trash', icon: 'trash', label: t('item.trash'), compact: true, onClick: async () => { if (await actions.trash(item.id)) close(); } }),
      ],
      narrow ? null : h(ToolbarButton, { icon: 'x', label: t('common.close'), compact: true, onClick: close }));
    body = [
      confirm === 'item' ? h(Confirm, { key: 'confirm', text: t('item.deleteQ', { name: item.name }), yes: t('item.deleteForever'), no: t('common.cancel'), onNo: () => setConfirm(null), onYes: async () => { if (await actions.remove(item.id)) close(); } }) : null,
      !item.editable && !item.unreadable ? h('div', { key: 'ro', style: { padding: '12px 16px 0' } }, h(Alert, { tone: 'info' }, t(fixed ? 'item.readOnlyShared' : 'item.readOnly'))) : null,
      h(ItemView, { key: item.id, api, item, actions, folder: data.folders.find((f) => f.id === item.folderId),
        sharing: item.unreadable ? null : h(ItemSharing, { api, item, data, actions }) }),
    ];
  }

  const open = !!(editing || item);
  const pane = h('section', { 'data-testid': 'vault-pane', style: { display: 'flex', flexDirection: 'column', flex: 1, minWidth: 0, height: '100%' } },
    bar,
    h('div', { style: { flex: 1, minHeight: 0, overflowY: 'auto' } },
      body ?? h(EmptyState, { icon: 'lock-open', title: t('pane.nothing'), description: t('pane.hint') })));

  const sidebar = h(Sidebar, {
    api, narrow, view, data, counts: tallies, folders: data.folders, folderCounts, onView: go, onClose: () => setMenu(false), onLock,
    onNewFolder: (name) => actions.saveFolder(name),
  });
  const tools = view === 'account'
    ? h(Account, { api, narrow, data, actions, onMenu: () => setMenu(true) })
    : view === 'tools'
    ? h(Tools, { api, narrow, data, actions, onMenu: () => setMenu(true), onOpenItem: (id) => { go('all'); setSelected(id); } })
    : kind === 'setup' || kind === 'manage' || kind === 'waiting'
      ? h(SharedPage, { api, narrow, data: { ...data, organisations, collections, waiting: data.waiting ?? [] }, view, actions, onMenu: () => setMenu(true), onView: go,
        onOpenItem: (id) => { go('all'); setSelected(id); }, removed, onRemoved: (entry) => setRemoved((r) => [...r.filter((x) => x.name !== entry.name), entry]) })
      : null;
  return h('div', { 'data-testid': 'vault-open', style: { display: 'flex', flex: 1, minHeight: 0, color: 'var(--color-foreground)' } },
    narrow ? (menu ? sidebar : null) : sidebar,
    // Both columns stay in the page at every width, one of them hidden on a phone: crossing
    // that width (a turned tablet) then keeps what is being typed.
    tools ?? [h('div', { key: 'list', style: { display: narrow && open ? 'none' : 'contents' } }, listColumn),
      h('div', { key: 'pane', style: { display: narrow && !open ? 'none' : 'contents' } }, pane)]);
}
