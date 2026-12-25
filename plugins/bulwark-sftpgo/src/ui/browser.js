// The SFTPGo folder browser shared by the file picker (F2) and the folder
// picker (F4): breadcrumb, a filter box for the current folder, and the rows,
// drawn with the app's UI kit. Pattern from Bulwark's Nextcloud plugin (AGPL-3.0).

import { createElement as h, useEffect, useRef, useState } from 'react';
import { Breadcrumbs, Button, EmptyState, Icon, List, ListRow, Loading, SearchInput } from '@plugin-host/ui';
import { breadcrumb, compactBreadcrumb } from '../lib/paths.js';
import { dragProps, dropProps } from '../lib/dnd.js';
import { useNetworkFolders } from '../lib/mounts.js';
import { useUnreachable } from '../lib/reach.js';
import { NetworkIcon } from './network-icon.js';
import { SYNC_COLOR, useSyncedFolders } from '../lib/sync.js';
import { SITE_COLOR, useSiteFolders } from '../lib/sites.js';
import { useMemo, useState as useDropState } from 'react';
import { DEFAULT_SORT, sortList } from '../lib/sort.js';
import { SortHeader } from './sort-header.js';
import { errorText } from '../lib/errors.js';
import { recallList, rememberList } from '../lib/last-list.js';
import { TagChips, tagged } from './tag-chips.js';
import { useNarrow } from './use-narrow.js';
import { formatDate, formatSize } from '../lib/format.js';

/** The listing of the folder at `path`, with a filter. */
export function useBrowser({ api, client, path, reloadKey = 0, onError, sort = DEFAULT_SORT }) {
  const locale = api.i18n.getLocale?.();
  const [filter, setFilter] = useState('');
  const [state, setState] = useState({ loading: true, entries: [], error: null });
  const [retry, setRetry] = useState(0);
  const seq = useRef(0);
  const lastPath = useRef(path);
  const seeded = useRef(false);
  const onErrorRef = useRef(onError);
  onErrorRef.current = onError;

  useEffect(() => { setFilter(''); }, [path]);
  // A reload (after a change, maybe made in a dialog's own frame) skips the
  // shared listing cache; moving to another folder may use it.
  const lastKey = useRef(reloadKey + ':' + retry);
  useEffect(() => {
    const mine = ++seq.current;
    const fresh = lastKey.current !== reloadKey + ':' + retry;
    lastKey.current = reloadKey + ':' + retry;
    // Keep the rows on screen while the next ones load: no blank flash.
    // Another folder: its rows are not these; the same folder reloading keeps them.
    const moved = lastPath.current !== path;
    lastPath.current = path;
    setState((s) => ({ ...s, entries: moved ? [] : s.entries, loading: true, error: null }));
    // A full reload: the last listing of this folder is drawn while the real one is asked for.
    if (!seeded.current && !moved) {
      seeded.current = true;
      void recallList(api, path).then((kept) => { if (kept && seq.current === mine) setState((s) => (s.loading && !s.entries.length ? { ...s, entries: kept } : s)); });
    }
    client.list(path, { locale, fresh }).then(
      (entries) => { if (seq.current === mine) { rememberList(api, path, entries); setState({ loading: false, entries, error: null }); } },
      (error) => {
        if (seq.current !== mine) return;
        setState({ loading: false, entries: [], error });
        onErrorRef.current?.(error);
      },
    );
  }, [client, path, reloadKey, retry]);

  const q = filter.trim().toLowerCase();
  const matching = q ? state.entries.filter((e) => e.name.toLowerCase().includes(q)) : state.entries;
  const shown = useMemo(() => sortList(matching, sort, locale), [state.entries, q, sort.key, sort.desc, locale]);
  return { ...state, client, shown, filter, setFilter, reload: () => setRetry((n) => n + 1) };
}

/** Breadcrumbs and the filter box. */
export function browserBar({ api, browser, path, onNavigate, sharedRoot = null, boxLabel = null }) {
  const t = api.i18n.t;
  return [
    // Deep paths collapse in the middle and the crumbs may shrink, so they never
    // push into the toolbar's buttons.
    h('div', { key: 'crumbs', style: { minWidth: 0, flex: '0 1 auto', overflow: 'hidden', whiteSpace: 'nowrap' }, title: path },
      h(Breadcrumbs, {
        items: compactBreadcrumb(path, { sharedRoot }).map((c) => ({ id: c.shared ? `shared:${c.path}` : c.path, label: c.shared ? t('app.sharedWithMe') : c.name || t('browser.home') })),
        onSelect: (id) => onNavigate(id.startsWith('shared:') ? id.slice(7) : id),
        label: t('browser.location'),
      })),
    h(SearchInput, { key: 'filter', value: browser.filter, onChange: browser.setFilter, placeholder: boxLabel ?? t('browser.filter'), label: boxLabel ?? t('browser.filter'), shortcut: '/' }),
  ];
}

// The kit shows our element as it is: the menu's colour, a folder's size.
const syncedIcon = () => h('span', { 'data-testid': 'synced-icon', style: { display: 'inline-flex', flex: 'none', color: SYNC_COLOR } }, h(Icon, { name: 'refresh', size: 'lg' }));
const siteIcon = (label) => h('span', { role: 'img', 'aria-label': label, title: label, 'data-testid': 'site-icon', style: { display: 'inline-flex', flex: 'none', color: SITE_COLOR } }, h(Icon, { name: 'world', size: 'lg' }));

/**
 * The rows. mode "files": tick files, open folders; "folder": only folders;
 * "manage" (Files page): click selects one file. `isDisabled(entry)` greys out
 * a file and `disabledHint` says why. `columns` adds a header and the date;
 * `before` goes above the rows (uploads); `empty` replaces the empty state.
 */
export function BrowserList({ api, browser, mode, selected, onNavigate, onToggle, isDisabled, disabledHint, columns = false, compact = false, before = null, empty = null, onMove = null, onFiles = null, marked = null, onMark = null, onMarkAll = null, sort = null, onSort = null, tagsOf = null, tagColumn = false }) {
  const t = api.i18n.t;
  const [over, setOver] = useDropState(null);
  const network = useNetworkFolders(api);               // shown with a server's icon (F23)
  const offline = useUnreachable(browser.client, network);
  const synced = useSyncedFolders(api, browser.shown);               // a synced folder has its own icon (F33)
  const sites = useSiteFolders(api, browser.shown);                 // so has one that feeds a website (F43)
  const locale = api.i18n.getLocale?.();
  // Tags (F42): their own column where the list has columns; after the name on a phone or beside the pane.
  const phone = useNarrow('(max-width: 639px)');
  const column = tagColumn && columns && !compact && !phone;
  const chips = (tags) => (!tags?.length ? '' : h(TagChips, { tags, max: 1, width: tags.length > 1 ? 68 : 96 }));
  const rows = mode === 'folder' ? browser.shown.filter((e) => e.isDir) : browser.shown;
  let body;
  if (browser.loading && rows.length === 0 && !browser.filter) {
    body = h(Loading, { label: t('browser.loading') });
  } else if (browser.error) {
    body = h(EmptyState, {
      icon: 'alert-triangle', compact: true, title: errorText(t, browser.error),
      actions: h(Button, { variant: 'secondary', size: 'sm', onClick: browser.reload }, t('common.retry')),
    });
  } else if (rows.length === 0) {
    body = !browser.filter && empty ? empty : h(EmptyState, { icon: 'folder-open', compact: true, title: browser.filter ? t('browser.noMatch') : mode === 'folder' ? t('browser.noFolders') : t('browser.empty') });
  } else {
    body = rows.map((entry) => {
      const isSelected = selected?.has(entry.path) ?? false;
      const off = !entry.isDir && (mode === 'folder' || isDisabled?.(entry));
      const tickable = mode === 'files' && !entry.isDir && !off;
      const markable = !!onMark;                        // Files page: tick several (F25)
      const item = h(ListRow, {
        title: column ? entry.name : tagged(entry.name, tagsOf?.get(entry.path), { dots: compact }),
        checkLabel: entry.name,
        subtitle: off && mode === 'files' ? disabledHint
          : compact ? [formatDate(entry.modified, locale), entry.isDir ? '' : formatSize(entry.size, locale)].filter(Boolean).join(' · ') : undefined,
        icon: !entry.isDir ? entry.name : network.has(entry.path) ? h(NetworkIcon, { size: 'lg', down: offline.has(entry.path), label: t('network.offline') }) : sites.has(entry.path) ? siteIcon(t('site.folder')) : synced.has(entry.path) ? syncedIcon() : 'folder',
        folder: entry.isDir,
        meta: compact ? undefined : columns ? [...(column ? [chips(tagsOf?.get(entry.path))] : []), entry.isDir ? '—' : formatSize(entry.size, locale), formatDate(entry.modified, locale)] : entry.isDir ? undefined : [formatSize(entry.size, locale)],
        selected: isSelected || !!marked?.has(entry.path),
        disabled: off,
        checked: markable ? !!marked?.has(entry.path) : tickable ? isSelected : undefined,
        onCheck: markable ? () => onMark(entry) : tickable ? () => onToggle?.(entry) : undefined,
        onClick: () => {
          if (entry.isDir) { onNavigate(entry.path); return; }
          if (tickable || (mode === 'manage' && !off)) onToggle?.(entry);
        },
      });
      // A network folder stays where it is: the file server doesn't move it.
      if (!onMove || network.has(entry.path)) return h('div', { key: entry.path, style: { display: 'contents' } }, item);
      // Drag any row onto a folder (here or in the menu) to move it there.
      return h('div', {
        key: entry.path, role: 'none', 'data-drag-path': entry.path, ...dragProps(entry.path),
        ...(entry.isDir ? dropProps(entry.path, onMove, setOver, onFiles) : {}),
        style: over === entry.path ? { outline: '2px solid var(--color-primary)', outlineOffset: -2, borderRadius: 4 } : undefined,
      }, item);
    });
  }
  const cols = columns && !onSort ? [
    { label: t('files.name') }, { label: t('files.size'), align: 'end' }, { label: t('files.modified'), align: 'end', hideNarrow: true },
  ] : undefined;
  const list = h(List, { label: t('browser.location'), columns: cols }, before, body);
  // The Files page sorts by its header, beside the pane too.
  const ticked = onMarkAll && rows.length ? rows.filter((e) => marked?.has(e.path)).length : 0;
  const all = onMarkAll && rows.length ? { checked: ticked === rows.length, some: ticked > 0, toggle: () => onMarkAll(ticked === rows.length ? [] : rows) } : null;
  return onSort ? h('div', null, h(SortHeader, { api, sort, onSort, compact, tagColumn: column, all }), list) : list;
}
