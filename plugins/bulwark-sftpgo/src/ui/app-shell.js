// The SFTPGo app's frame, laid out like Bulwark's Contacts and Calendar: a
// left menu (header with the app name and Upload, Home with its folders as a tree
// (SPEC F11), Links with share and upload links, the space used at the bottom (F32))
// and the content on the right. On phones the menu folds behind a button.

import { ShellBar, useShellMerged } from '../lib/shell-header.js';
import { createElement as h, useEffect, useMemo, useRef, useState } from 'react';
import { Icon, ToolbarButton } from '@plugin-host/ui';
import { hostOf, parentPath } from '../lib/paths.js';
import { ancestors, currentFolder, treeKey, visibleRows } from '../lib/tree.js';
import { dragProps, dropProps, takeProps } from '../lib/dnd.js';
import { SECTIONS, openRoute, pagePath } from '../lib/routes.js';
import { projectsClient } from '../lib/projects.js';
import { NETWORK_COLOR, useNetworkFolders } from '../lib/mounts.js';
import { useUnreachable } from '../lib/reach.js';
import { NetworkIcon } from './network-icon.js';
import { SYNC_COLOR, useSync, useSyncedFolders } from '../lib/sync.js';
import { SITE_COLOR, sitesFirst, useSiteFolders } from '../lib/sites.js';
import { useShares } from '../lib/sharing.js';
import { DriveUsage } from './status-bar.js';
import { keepBranches, recallBranches } from '../lib/last-list.js';
import { MENU_OPEN_KEY, MENU_TREE_KEY, keep, loadMenu, readSections, treeToKeep } from '../lib/menu-memory.js';

const SIDEBAR_WIDTH = 256;

// Icon colours like Mail's sidebar (its role colours: theme chart tokens at 80%).
const tint = (token) => `color-mix(in srgb, var(${token}) 80%, transparent)`;
export const ICON_COLORS = {
  home: tint('--color-chart-1'),       // as Inbox
  folder: tint('--color-warning'),     // folder yellow
  shares: tint('--color-chart-2'),     // as Sent
  uploads: tint('--color-info'),
  people: tint('--color-chart-4'),     // folders shared with people (F34)
  network: NETWORK_COLOR,              // a network folder (F23)
  tags: tint('--color-chart-5'),       // tags (F42): the section; each tag keeps its own colour
};

const styles = {
  shell: { display: 'flex', height: '100%', background: 'var(--color-background)' },
  side: {
    width: SIDEBAR_WIDTH, flex: `0 0 ${SIDEBAR_WIDTH}px`, display: 'flex', flexDirection: 'column',
    borderInlineEnd: '1px solid var(--color-border)', background: 'var(--color-secondary, var(--color-background))', height: '100%',
    minWidth: 0, overflow: 'hidden',
  },
  sideOverlay: { position: 'fixed', inset: 0, zIndex: 20, width: '100%', flex: 'none' },
  header: {
    display: 'flex', alignItems: 'center', gap: 8, padding: '0 8px 0 12px', height: 56,
    borderBottom: '1px solid var(--color-border)', fontWeight: 600, fontSize: 15,
  },
  // Never sideways: rows shrink and names end in an ellipsis (full path on hover).
  scroll: { flex: 1, overflowY: 'auto', overflowX: 'hidden', padding: '6px 0', minWidth: 0 },
  group: {
    // As Mail's section titles: 14 px, semibold, the foreground colour, 20 px above (12 for the first).
    display: 'flex', alignItems: 'center', gap: 6, padding: '20px 12px 4px', fontSize: 14, fontWeight: 600, lineHeight: '20px',
    fontFamily: 'inherit', color: 'var(--color-foreground)', background: 'none', border: 0, width: '100%', cursor: 'pointer', textAlign: 'start',
  },
  groupButton: { display: 'flex', alignItems: 'center', border: 0, background: 'none', padding: 0, font: 'inherit', color: 'inherit', cursor: 'pointer' },
  groupFirst: { padding: '12px 12px 4px' },           // the shorthand: React would lose a lone paddingTop's reset
  row: (active, indent) => ({
    display: 'flex', alignItems: 'center', gap: 10, width: '100%', minWidth: 0, boxSizing: 'border-box', overflow: 'hidden', border: 0, cursor: 'pointer', textAlign: 'start',
    padding: `7px 12px 7px ${indent ? 26 : 14}px`, fontSize: 14,
    color: active ? 'var(--color-primary)' : 'var(--color-foreground)',
    background: active ? 'color-mix(in srgb, var(--color-primary) 12%, transparent)' : 'transparent',
    fontWeight: active ? 500 : 400,
  }),
  label: { flex: 1, minWidth: 0, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' },
  count: { fontSize: 12, color: 'var(--color-muted-foreground)', fontVariantNumeric: 'tabular-nums' },
  main: { flex: 1, minWidth: 0, height: '100%', overflowY: 'auto' },
};

function NavRow({ icon, label, count, active, indent, color, title, onClick }) {
  return h('button', {
    type: 'button', style: styles.row(active, indent), onClick, 'aria-current': active ? 'page' : undefined,
    title,
    onMouseEnter: (e) => { if (!active) e.currentTarget.style.background = 'color-mix(in srgb, var(--color-muted) 60%, transparent)'; },
    onMouseLeave: (e) => { if (!active) e.currentTarget.style.background = 'transparent'; },
  },
  icon ? h('span', { style: { display: 'flex', justifyContent: 'center', width: 16, color: color || (active ? 'var(--color-primary)' : 'var(--color-muted-foreground)') } }, h(Icon, { name: icon, size: 'md' })) : null,
  h('span', { style: styles.label }, label),
  count === undefined || count === null ? null : h('span', { style: styles.count }, count));
}

/** A tag of the menu takes what is dragged onto it. */
function TagDrop({ take, children }) {
  const [over, setOver] = useState(false);
  return h('div', { ...takeProps(take, setOver), style: over ? { outline: '2px solid var(--color-primary)', outlineOffset: -2, borderRadius: 4, background: 'color-mix(in srgb, var(--color-primary) 18%, transparent)' } : undefined }, children);
}

// The key of a section of its own in the tree ("Shared with me", "Network folders").
const SHARED = '\u0000shared';

// `shared`: the folders [{path, name}] of such a section, to draw their tree under `label`;
// without it, one's own folders, from Home, leaving out those of the sections (`sharedPaths`).
function FolderTree({ api, tree, active, onOpen, onMove, sharedPaths, network, synced = new Set(), sites = new Set(), shared = null, label = null, offline = new Set() }) {
  const t = api.i18n.t;
  const [over, setOver] = useState(null);
  const hover = { background: 'color-mix(in srgb, var(--color-primary) 18%, transparent)', outline: '2px solid var(--color-primary)', outlineOffset: -2 };
  // Hovering a closed folder while dragging opens it after a moment.
  useEffect(() => {
    if (!over || over === '/' || tree.expanded.has(over)) return undefined;
    const id = setTimeout(() => tree.toggle(over), 700);
    return () => clearTimeout(id);
  }, [over]);
  const branches = useMemo(() => {
    if (shared) return new Map(tree.branches).set(SHARED, { status: 'ok', folders: sitesFirst(shared, sites).map(({ path, name }) => ({ path, name })) });
    if (!sharedPaths.size) return tree.branches;
    return new Map([...tree.branches].map(([path, branch]) => [path, {
      ...branch,
      folders: (branch.folders || []).filter((folder) => !sharedPaths.has(folder.path)),
    }]));
  }, [tree.branches, sharedPaths, shared, sites]);
  const rows = useMemo(() => visibleRows(branches, tree.expanded, shared ? SHARED : '/'), [branches, tree.expanded]);
  const [focus, setFocus] = useState(null); // index into rows; -1 = Home
  const refs = useRef([]);
  const homeRef = useRef(null);
  useEffect(() => {
    if (focus === null) return;
    (focus === -1 ? homeRef.current : refs.current[focus])?.focus();
  }, [focus, rows]);
  const activeIndex = rows.findIndex((r) => r.path === active);
  const tabIndexFor = (i) => ((focus ?? Math.max(activeIndex, 0)) === i ? 0 : -1);
  const onKey = (i) => (e) => {
    const act = treeKey(e.key, rows, i);
    if (!act) return;
    e.preventDefault();
    if ('focus' in act) setFocus(act.focus);
    else if (act.toggle) tree.toggle(act.toggle);
    else if (act.open) onOpen(act.open);
  };
  const row = (r, i) => {
    // Indent stops growing after 6 levels, so deep folders keep room for their name.
    const pad = 14 + Math.min(r.level, 6) * 14;
    if (r.error) {
      return h('button', { key: `e:${r.error}`, type: 'button', ref: (el) => { refs.current[i] = el; }, tabIndex: tabIndexFor(i), onKeyDown: onKey(i), role: 'treeitem', 'aria-level': r.level + 1,
        style: { ...styles.row(false), paddingInlineStart: pad, color: 'var(--color-muted-foreground)', fontSize: 13 }, onClick: () => tree.retry(r.error) },
      h(Icon, { name: 'alert-triangle', size: 'xs' }), h('span', { style: styles.label }, t('tree.error')));
    }
    if (r.more) {
      return h('button', { key: `m:${r.more}`, type: 'button', ref: (el) => { refs.current[i] = el; }, tabIndex: tabIndexFor(i), onKeyDown: onKey(i), role: 'treeitem', 'aria-level': r.level + 1,
        style: { ...styles.row(false), paddingInlineStart: pad, color: 'var(--color-muted-foreground)', fontSize: 13 }, onClick: () => onOpen(r.more) },
      h('span', { style: styles.label }, t('tree.showAll')));
    }
    const on = r.path === active;
    return h('div', {
      key: r.path, role: 'treeitem', 'aria-level': r.level + 1, 'aria-expanded': r.hasChildren ? r.open : undefined, 'aria-selected': on, 'data-path': r.path,
      // Dragged onto another folder it moves there; others can be dropped on it.
      ...(onMove ? { ...(network.has(r.path) ? {} : dragProps(r.path)), ...dropProps(r.path, onMove, setOver) } : {}),
      style: { ...styles.row(on), padding: 0, paddingInlineStart: pad - 18, gap: 0, ...(over === r.path ? hover : {}) },
    },
    h('button', {
      type: 'button', tabIndex: -1, 'aria-label': t(r.open ? 'tree.close' : 'tree.open', { name: r.name }),
      style: { display: 'flex', alignItems: 'center', justifyContent: 'center', width: 18, height: 28, border: 0, background: 'none', cursor: r.hasChildren ? 'pointer' : 'default', color: 'var(--color-muted-foreground)', visibility: r.hasChildren ? 'visible' : 'hidden', flex: 'none' },
      onClick: (e) => { e.stopPropagation(); if (r.hasChildren) tree.toggle(r.path); },
    }, r.status === 'loading' && r.open ? h(Icon, { name: 'loader-2', size: 'xs' }) : h(Icon, { name: r.open ? 'chevron-down' : 'chevron-right', size: 'xs' })),
    h('button', {
      type: 'button', ref: (el) => { refs.current[i] = el; }, tabIndex: tabIndexFor(i), onKeyDown: onKey(i), onFocus: () => setFocus(i),
      style: { display: 'flex', alignItems: 'center', gap: 8, flex: 1, minWidth: 0, border: 0, background: 'none', cursor: 'pointer', color: 'inherit', font: 'inherit', padding: '7px 12px 7px 2px', textAlign: 'start' },
      onClick: () => onOpen(r.path), 'aria-current': on ? 'page' : undefined,
    },
    network.has(r.path) ? h(NetworkIcon, { size: 'md', down: offline.has(r.path), label: t('network.offline') })
      : sites.has(r.path) ? h('span', { role: 'img', 'aria-label': t('site.folder'), title: t('site.folder'), 'data-testid': 'site-icon', style: { display: 'flex', color: SITE_COLOR } }, h(Icon, { name: 'world', size: 'md' }))
      : h('span', { style: { display: 'flex', color: synced.has(r.path) ? SYNC_COLOR : ICON_COLORS.folder } }, h(Icon, { name: synced.has(r.path) ? 'refresh' : r.open ? 'folder-open' : 'folder', size: 'md' })),
    h('span', { style: styles.label, title: r.path }, r.name)));
  };
  refs.current = [];
  return h('div', { role: 'tree', 'aria-label': label ?? t(shared ? 'app.sharedWithMe' : 'app.home') },
    h('div', { role: 'group' }, rows.map(row)));
}

/** A section of the menu: its coloured icon, its title, what it holds. */
function Group({ label, icon, color, open, onToggle, first = false, current = false, onLabel = null, dropTo = null, children }) {
  const [over, setOver] = useState(null);
  const style = { ...styles.group, ...(first ? styles.groupFirst : {}), ...(over ? { background: 'color-mix(in srgb, var(--color-primary) 18%, transparent)' } : {}) };
  // With onLabel the title opens something (Home) and the chevron alone folds the group.
  const chevron = h(Icon, { name: open ? 'chevron-down' : 'chevron-right', size: 'xs' });
  // Section headings are words only (lip, 2026-12-14); the entries under them keep their icons.
  const mark = null;
  return h('div', null,
    onLabel
      ? h('div', { style: { ...style, cursor: 'default' }, ...(dropTo ? dropTo(setOver) : {}) },
        h('button', { type: 'button', onClick: onToggle, 'aria-expanded': open, 'aria-label': label, style: styles.groupButton }, chevron),
        mark,
        h('button', { type: 'button', onClick: onLabel, 'aria-current': current ? 'page' : undefined, style: { ...styles.groupButton, flex: 1, textAlign: 'start', color: current ? 'var(--color-primary)' : 'inherit' } }, label))
      : h('button', { type: 'button', style, onClick: onToggle, 'aria-expanded': open }, chevron, mark, label),
    open ? children : null);
}

// Open folders survive the page moving around (and the frame, while it lives);
// they are kept with the account too, so a reload or another device finds them open.
const remembered = new Set();
let recalled = null;
const rememberTree = (api) => keep(api, MENU_TREE_KEY, treeToKeep(remembered));

/**
 * The folder tree: branches loaded on demand (folders only), the open set, and
 * the path to `target` open. `root`: the shared folder `target` is in or below; the way
 * is then opened from there, that folder included. Everything reloads when `reloadKey` changes.
 */
export function useFolderTree(client, reloadKey, target, root = null, api = null) {
  const [branches, setBranches] = useState(() => new Map());
  const [expanded, setExpanded] = useState(() => new Set(remembered));
  // Once per frame: the folders left open last time, added to those opened since.
  useEffect(() => {
    if (!api) return;
    recalled ??= loadMenu(api).then((m) => m.tree);
    let live = true;
    void recalled.then((tree) => {
      if (!live || !tree.length) return;
      tree.forEach((p) => remembered.add(p));
      setExpanded((e) => (tree.every((p) => e.has(p)) ? e : new Set([...e, ...tree])));
    });
    return () => { live = false; };
  }, [api]);
  const loading = useRef(new Set());
  const fresh = useRef(false);
  const load = (path) => {
    if (loading.current.has(path)) return;
    loading.current.add(path);
    setBranches((b) => new Map(b).set(path, { status: 'loading', folders: b.get(path)?.folders ?? [] }));
    client.list(path, { fresh: fresh.current }).then(
      (entries) => setBranches((b) => new Map(b).set(path, { status: 'ok', folders: entries.filter((e) => e.isDir).map((e) => ({ path: e.path, name: e.name })) })),
      () => setBranches((b) => new Map(b).set(path, { status: 'error', folders: [] })),
    ).finally(() => loading.current.delete(path));
  };
  // A change anywhere: forget what was loaded; the effect below loads what's open again.
  useEffect(() => {
    // Keep the branches on screen and list each known one again: each is replaced when its answer arrives.
    setBranches(new Map());
  }, [client]);
  useEffect(() => {
    if (!reloadKey) return;
    fresh.current = true; setTimeout(() => { fresh.current = false; }, 3000);
    for (const p of new Set(['/', ...expanded, ...branches.keys()])) load(p);
  }, [reloadKey]);
  // The way to the current place is open.
  useEffect(() => {
    if (!target) return;
    // Its parents only: the target may be a selected file, and it is highlighted anyway.
    let path = ancestors(parentPath(target)).slice(1);
    // In a shared folder: from that folder down, itself open, and nothing of one's own above.
    if (root) path = [root, ...path.filter((p) => p.startsWith(`${root}/`))];
    setExpanded((e) => {
      const missing = path.filter((p) => !e.has(p));
      if (!missing.length) return e;
      const next = new Set(e); missing.forEach((p) => { next.add(p); remembered.add(p); });
      rememberTree(api);
      return next;
    });
  }, [target, root]);
  // Load Home and every open folder not loaded yet (or only drawn from the last visit).
  useEffect(() => {
    for (const p of ['/', ...expanded]) { const b = branches.get(p); if (!b || b.stale) load(p); }
  }, [branches, expanded]);
  // A full reload: the branches seen last time are drawn at once, then loaded again behind them.
  useEffect(() => {
    if (!api) return;
    let live = true;
    void recallBranches(api).then((kept) => {
      if (!live || !kept.length) return;
      setBranches((b) => { const n = new Map(b); for (const [p, folders] of kept) if (!n.has(p)) n.set(p, { status: 'ok', folders, stale: true }); return n; });
    });
    return () => { live = false; };
  }, [api]);
  useEffect(() => {
    const done = [...branches].filter(([, v]) => v.status === 'ok' && !v.stale).map(([p, v]) => [p, v.folders]);
    if (api && done.length) keepBranches(api, done);
  }, [branches]);
  const toggle = (path) => setExpanded((e) => {
    const next = new Set(e);
    if (next.has(path)) { next.delete(path); remembered.delete(path); } else { next.add(path); remembered.add(path); }
    rememberTree(api);
    return next;
  });
  return { branches, expanded, toggle, load, retry: (path) => { setBranches((b) => { const n = new Map(b); n.delete(path); return n; }); } };
}

/** Link counts for the menu; reloads when `reloadKey` changes. */
export function useSidebarData(client, reloadKey) {
  const [data, setData] = useState({ shares: null, uploads: null });
  useEffect(() => {
    let live = true;
    client.listShares().then((s) => {
      if (live) setData((d) => ({ ...d, shares: s.filter((x) => x.scope !== 2).length, uploads: s.filter((x) => x.scope === 2).length }));
    }, () => {});
    return () => { live = false; };
  }, [client, reloadKey]);
  return data;
}

/** Shared mounts are listed separately from a person's own folder tree. */
export function useSharedFolders(api, reloadKey) {
  const [folders, setFolders] = useState([]);
  useEffect(() => {
    let live = true;
    (async () => {
      try {
        const service = await projectsClient(api);
        const list = service ? await service.shared() : [];
        if (live) setFolders(Array.isArray(list) ? list.filter((folder) => folder?.name && folder?.path) : []);
      } catch {
        if (live) setFolders([]);
      }
    })();
    return () => { live = false; };
  }, [api, reloadKey]);
  return folders;
}

export function AppShell({ api, client, connection, route, narrow, reloadKey, onUpload, onMove, onTagDrop = null, sharedFolders = [], menu = false, setMenu = () => {}, usage = null, tags = null, onChanged = () => {}, children }) {
  const t = api.i18n.t;
  const data = useSidebarData(client, reloadKey);
  const network = useNetworkFolders(api, reloadKey);
  const offline = useUnreachable(client, network);
  const synced = useSyncedFolders(api, reloadKey);
  const sites = useSiteFolders(api, reloadKey);
  // The folder shown on the right (or holding the selected or edited file).
  const target = route.kind === 'files' || route.kind === 'edit' || route.kind === 'view' ? route.target : null;
  const sharedPaths = useMemo(() => new Set(sharedFolders.map((folder) => folder.path)), [sharedFolders]);
  // The shared folder the place is in, if any (the innermost, should they nest).
  const sharedRoot = target === null ? null : sharedFolders.map((folder) => folder.path)
    .filter((path) => target === path || target.startsWith(`${path}/`)).sort((a, b) => b.length - a.length)[0] ?? null;
  // Network folders (F23) have a section of their own, as the shared ones.
  const networkList = useMemo(() => [...network].filter((path) => !sharedPaths.has(path)).sort((a, b) => a.localeCompare(b))
    .map((path) => ({ path, name: path.slice(path.lastIndexOf('/') + 1) })), [network, sharedPaths]);
  const networkRoot = target === null ? null : networkList.map((folder) => folder.path)
    .filter((path) => target === path || target.startsWith(`${path}/`)).sort((a, b) => b.length - a.length)[0] ?? null;
  const elsewhere = useMemo(() => new Set([...sharedPaths, ...network]), [sharedPaths, network]);
  const viewing = route.kind === 'edit' || route.kind === 'view';
  const root = sharedRoot ?? networkRoot;            // the section the place is in, if not Home
  const tree = useFolderTree(client, reloadKey, target === null ? null : viewing ? parentPath(target) : target, root, api);
  const current = target === null ? null : viewing ? parentPath(target) : target === root ? target : currentFolder(target, tree.branches);
  const active = root ? null : current;                                    // in one's own tree
  const sharedCurrent = sharedRoot ? current : null;                       // under "Shared with me"
  const networkCurrent = !sharedRoot && networkRoot ? current : null;      // under "Network folders"
  // Look inside the current folder too, so its chevron shows only when it has subfolders.
  const known = current && current !== '/' && tree.branches.get(parentPath(current))?.folders?.some((f) => f.path === current);
  useEffect(() => { if (known && !tree.branches.has(current)) tree.load(current); }, [known, current, tree.branches]);
  const [open, setOpenNow] = useState(() => readSections(null));
  useEffect(() => {
    let live = true;
    void loadMenu(api).then((m) => { if (live) setOpenNow(m.sections); });
    return () => { live = false; };
  }, [api]);
  // A section folded or unfolded stays so, here and on the person's other devices.
  const setOpen = (change) => setOpenNow((o) => { const next = change(o); keep(api, MENU_OPEN_KEY, next); return next; });
  const sync = useSync(api, reloadKey);
  const people = useShares(api, reloadKey);
  const go = (path) => { setMenu(false); void openRoute(api, path); };
  const account = connection.conn?.username ? `${connection.conn.username} · ${hostOf(connection.conn.origin)}` : hostOf(connection.conn?.origin ?? '');

  // Tags (F42): mine, then each group's under its name.
  const tagRow = (tag) => {
    const row = h(NavRow, { key: tag.id, icon: 'tag', color: tag.color, label: tag.name, title: tag.name, count: tag.count || undefined, active: route.kind === 'tags' && route.id === tag.id, onClick: () => go(`${SECTIONS.tags}/${tag.id}`) });
    return onTagDrop ? h(TagDrop, { key: tag.id, take: (source) => void onTagDrop(source, tag) }, row) : row;
  };
  const tagGroups = (tags?.groups || []).map((g) => [g, tags.tags.filter((x) => x.group === g)]).filter(([, list]) => list.length);
  const newTag = async () => {
    setMenu(false);
    const result = await api.ui.openDialog({ title: t('labels.new'), slot: 'plugin-dialog', width: 420, extraProps: { view: 'tag', groups: tags.groups } });
    if (result?.changed) onChanged();
  };
  // Always there with the service, so that the first tag can be made from here.
  const tagMenu = tags?.available ? h(Group, { icon: 'tags', color: ICON_COLORS.tags, label: t('labels.title'), open: open.tags, onToggle: () => setOpen((o) => ({ ...o, tags: !o.tags })) },
    tags.tags.filter((x) => !x.group).map(tagRow),
    tagGroups.map(([g, list]) => h('div', { key: g, role: 'group', 'aria-label': g },
      h('div', { style: { display: 'flex', alignItems: 'center', gap: 6, padding: '8px 14px 2px', fontSize: 12, color: 'var(--color-muted-foreground)' } }, h(Icon, { name: 'users', size: 'xs' }), g),
      list.map(tagRow))),
    h(NavRow, { icon: 'plus', label: t('labels.new'), onClick: () => void newTag() })) : null;

  const sidebar = h('nav', { style: narrow ? { ...styles.side, ...styles.sideOverlay } : styles.side, 'aria-label': t('app.menu') },
    h(ShellBar, { on: narrow, title: t('page.title'), lead: 'back', onBack: () => setMenu(false), actions: onUpload ? h(ToolbarButton, { icon: 'upload', label: t('files.upload'), onClick: () => { setMenu(false); onUpload(); } }) : null, bar: 'div', barProps: { style: styles.header } },
      narrow ? h(ToolbarButton, { icon: 'x', label: t('common.close'), compact: true, onClick: () => setMenu(false) }) : null,
      h('span', { style: { flex: 1 } }, t('page.title')),
      onUpload ? h(ToolbarButton, { icon: 'upload', label: t('files.upload'), compact: true, onClick: () => { setMenu(false); onUpload(); } }) : null),
    h('div', { style: styles.scroll },
      h(Group, { first: true, icon: 'home', color: ICON_COLORS.home, label: t('app.home'), open: open.files, current: active === '/', onLabel: () => go(''), dropTo: onMove ? (setOver) => dropProps('/', onMove, setOver) : null, onToggle: () => setOpen((o) => ({ ...o, files: !o.files })) },
        h(FolderTree, { api, tree, active: active === '/' ? null : active, onOpen: (p) => go(pagePath(p)), onMove, sharedPaths: elsewhere, network, synced, sites })),
      sharedFolders.length ? h(Group, { icon: 'users', color: ICON_COLORS.people, label: t('app.sharedWithMe'), open: open.shared, onToggle: () => setOpen((o) => ({ ...o, shared: !o.shared })) },
        h(FolderTree, { api, tree, shared: sharedFolders, active: sharedCurrent, onOpen: (p) => go(pagePath(p)), onMove, sharedPaths, network, synced, sites })) : null,
      networkList.length ? h(Group, { icon: 'server', color: ICON_COLORS.network, label: t('app.network'), open: open.network, onToggle: () => setOpen((o) => ({ ...o, network: !o.network })) },
        h(FolderTree, { api, tree, shared: networkList, label: t('app.network'), offline, active: networkCurrent, onOpen: (p) => go(pagePath(p)), onMove, sharedPaths, network, synced, sites })) : null,
      h(Group, { icon: 'link', color: ICON_COLORS.shares, label: t('app.links'), open: open.links, onToggle: () => setOpen((o) => ({ ...o, links: !o.links })) },
        h(NavRow, { icon: 'link', color: ICON_COLORS.shares, label: t('app.shareLinks'), count: data.shares, active: route.kind === 'shares', onClick: () => go(SECTIONS.shares) }),
        h(NavRow, { icon: 'cloud-upload', color: ICON_COLORS.uploads, label: t('app.uploadLinks'), count: data.uploads, active: route.kind === 'uploads', onClick: () => go(SECTIONS.uploads) }),
        people.available ? h(NavRow, { icon: 'users', color: ICON_COLORS.people, label: t('app.people'), count: people.data ? people.data.owned.length || undefined : undefined, active: route.kind === 'people', onClick: () => go(SECTIONS.people) }) : null),
      tagMenu,
      h('div', { style: { height: 1, background: 'var(--color-border)', margin: '8px 14px' } }),
      sync.available ? h(NavRow, { icon: 'refresh', color: ICON_COLORS.shares, label: `${t('sync.title')} (${t('sync.beta')})`, count: sync.state?.offers?.length || undefined, active: route.kind === 'sync', onClick: () => go(SECTIONS.sync) }) : null,
      h(NavRow, { icon: 'device-laptop', color: ICON_COLORS.home, label: t('help.title'), active: route.kind === 'help', onClick: () => go(SECTIONS.help) })),
    h(DriveUsage, { api, usage }));

  // Phones: the menu covers the page while open; each view's toolbar has the button (MenuButton).
  if (narrow) return h('div', { style: { height: '100%', overflowY: 'auto' } }, menu ? sidebar : null, children);
  return h('div', { style: styles.shell }, sidebar, h('main', { style: styles.main }, children));
}

/** The button that opens the menu on phones; views put it first in their toolbar. */
export function MenuButton({ api, onClick }) {
  if (useShellMerged()) return null;                    // the webmail's header has the ☰
  return h(ToolbarButton, { icon: 'menu-2', label: api.i18n.t('app.menu'), compact: true, onClick });
}
