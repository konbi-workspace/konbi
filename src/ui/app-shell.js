// The SFTPGo app's frame, laid out like Bulwark's Contacts and Calendar: a
// left menu (header with the app name and Upload, My files with the top
// folders, Links with share and upload links, the account at the bottom)
// and the content on the right. On phones the menu folds behind a button.

import { createElement as h, useEffect, useState } from 'react';
import { Icon, Text, ToolbarButton } from '@plugin-host/ui';
import { hostOf } from '../lib/paths.js';
import { SECTIONS, openRoute, pagePath } from '../lib/routes.js';

const SIDEBAR_WIDTH = 256;

const styles = {
  shell: { display: 'flex', height: '100%', background: 'var(--color-background)' },
  side: {
    width: SIDEBAR_WIDTH, flex: `0 0 ${SIDEBAR_WIDTH}px`, display: 'flex', flexDirection: 'column',
    borderInlineEnd: '1px solid var(--color-border)', background: 'var(--color-sidebar, var(--color-background))', height: '100%',
  },
  sideOverlay: { position: 'fixed', inset: 0, zIndex: 20, width: '100%', flex: 'none' },
  header: {
    display: 'flex', alignItems: 'center', gap: 8, padding: '0 8px 0 12px', height: 56,
    borderBottom: '1px solid var(--color-border)', fontWeight: 600, fontSize: 15,
  },
  scroll: { flex: 1, overflowY: 'auto', padding: '6px 0' },
  group: {
    display: 'flex', alignItems: 'center', gap: 4, padding: '12px 14px 4px', fontSize: 12,
    color: 'var(--color-muted-foreground)', background: 'none', border: 0, width: '100%', cursor: 'pointer', textAlign: 'start',
  },
  row: (active, indent) => ({
    display: 'flex', alignItems: 'center', gap: 10, width: '100%', border: 0, cursor: 'pointer', textAlign: 'start',
    padding: `7px 12px 7px ${indent ? 26 : 14}px`, fontSize: 14,
    color: active ? 'var(--color-primary)' : 'var(--color-foreground)',
    background: active ? 'color-mix(in srgb, var(--color-primary) 12%, transparent)' : 'transparent',
    fontWeight: active ? 500 : 400,
  }),
  label: { flex: 1, minWidth: 0, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' },
  count: { fontSize: 12, color: 'var(--color-muted-foreground)', fontVariantNumeric: 'tabular-nums' },
  footer: { borderTop: '1px solid var(--color-border)', padding: '10px 14px', fontSize: 12, color: 'var(--color-muted-foreground)' },
  main: { flex: 1, minWidth: 0, height: '100%', overflowY: 'auto' },
};

function NavRow({ icon, label, count, active, indent, onClick }) {
  return h('button', {
    type: 'button', style: styles.row(active, indent), onClick, 'aria-current': active ? 'page' : undefined,
    onMouseEnter: (e) => { if (!active) e.currentTarget.style.background = 'color-mix(in srgb, var(--color-muted) 60%, transparent)'; },
    onMouseLeave: (e) => { if (!active) e.currentTarget.style.background = 'transparent'; },
  },
  h('span', { style: { display: 'flex', width: 16, color: active ? 'var(--color-primary)' : 'var(--color-muted-foreground)' } }, h(Icon, { name: icon, size: 'sm' })),
  h('span', { style: styles.label }, label),
  count === undefined || count === null ? null : h('span', { style: styles.count }, count));
}

function Group({ label, open, onToggle, children }) {
  return h('div', null,
    h('button', { type: 'button', style: styles.group, onClick: onToggle, 'aria-expanded': open },
      h(Icon, { name: open ? 'chevron-down' : 'chevron-right', size: 'xs' }), label),
    open ? children : null);
}

/** Top folders and link counts for the menu; reloads when `reloadKey` changes. */
export function useSidebarData(client, reloadKey) {
  const [data, setData] = useState({ folders: null, shares: null, uploads: null });
  useEffect(() => {
    let live = true;
    client.list('/').then((e) => { if (live) setData((d) => ({ ...d, folders: e.filter((x) => x.isDir) })); }, () => {});
    client.listShares().then((s) => {
      if (live) setData((d) => ({ ...d, shares: s.filter((x) => x.scope !== 2).length, uploads: s.filter((x) => x.scope === 2).length }));
    }, () => {});
    return () => { live = false; };
  }, [client, reloadKey]);
  return data;
}

export function AppShell({ api, client, connection, route, narrow, reloadKey, onUpload, menu = false, setMenu = () => {}, children }) {
  const t = api.i18n.t;
  const data = useSidebarData(client, reloadKey);
  const [open, setOpen] = useState({ files: true, links: true });
  const go = (path) => { setMenu(false); void openRoute(api, path); };
  const inFiles = route.kind === 'files';
  const top = inFiles && route.target !== '/' ? '/' + route.target.slice(1).split('/')[0] : null;
  const account = connection.conn?.username ? `${connection.conn.username} · ${hostOf(connection.conn.origin)}` : hostOf(connection.conn?.origin ?? '');

  const sidebar = h('nav', { style: narrow ? { ...styles.side, ...styles.sideOverlay } : styles.side, 'aria-label': t('app.menu') },
    h('div', { style: styles.header },
      narrow ? h(ToolbarButton, { icon: 'x', label: t('common.close'), compact: true, onClick: () => setMenu(false) }) : null,
      h('span', { style: { flex: 1 } }, t('page.title')),
      onUpload ? h(ToolbarButton, { icon: 'upload', label: t('files.upload'), compact: true, onClick: () => { setMenu(false); onUpload(); } }) : null),
    h('div', { style: styles.scroll },
      h(Group, { label: t('app.myFiles'), open: open.files, onToggle: () => setOpen((o) => ({ ...o, files: !o.files })) },
        h(NavRow, { icon: 'home', label: t('browser.home'), active: inFiles && route.target === '/', onClick: () => go('') }),
        (data.folders ?? []).map((f) => h(NavRow, {
          key: f.path, icon: 'folder', label: f.name, indent: true, active: top === f.path, onClick: () => go(pagePath(f.path)),
        }))),
      h(Group, { label: t('app.links'), open: open.links, onToggle: () => setOpen((o) => ({ ...o, links: !o.links })) },
        h(NavRow, { icon: 'link', label: t('app.shareLinks'), count: data.shares, active: route.kind === 'shares', onClick: () => go(SECTIONS.shares) }),
        h(NavRow, { icon: 'cloud-upload', label: t('app.uploadLinks'), count: data.uploads, active: route.kind === 'uploads', onClick: () => go(SECTIONS.uploads) }))),
    h('div', { style: styles.footer, title: account },
      h(Text, { tone: 'muted', size: 'xs', truncate: true }, t('app.signedIn', { account }))));

  // Phones: the menu covers the page while open; each view's toolbar has the button (MenuButton).
  if (narrow) return h('div', { style: { height: '100%', overflowY: 'auto' } }, menu ? sidebar : null, children);
  return h('div', { style: styles.shell }, sidebar, h('main', { style: styles.main }, children));
}

/** The button that opens the menu on phones; views put it first in their toolbar. */
export function MenuButton({ api, onClick }) {
  return h(ToolbarButton, { icon: 'menu-2', label: api.i18n.t('app.menu'), compact: true, onClick });
}
