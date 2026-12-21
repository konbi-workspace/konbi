// F6: the SFTPGo app (api.ui.setPages, slot "app-page"): a left menu
// (app-shell.js) and, on the right, a folder or a list of links. Every place
// has its own URL (lib/routes.js): /apps/drive/files/<folder>, or
// /<folder>/<file> to open a folder with that file selected. Moving around goes through api.ui.openPage, so
// Back, Forward, reload and bookmarks work. Upload (button or drop), new
// folder, refresh; on a file: download, attach to a new message, rename,
// delete, open in SFTPGo. Layout after Bulwark's Nextcloud plugin (AGPL-3.0).

import { ShellBar, useShellEvents } from '../lib/shell-header.js';
import { isFileDrag, isFixedFolder, moveTarget } from '../lib/dnd.js';
import { sendDrop, takeDrop } from '../lib/upload-run.js';
import { droppedEntries } from '../lib/upload-tree.js';
import { moveInto } from '../lib/transfer.js';
import { projectsClient } from '../lib/projects.js';
import { SelectionBar, useBulkActions, useSelection } from './selection.js';
import { useSort } from './use-sort.js';
import { useNarrow } from './use-narrow.js';
import { MIN_SEARCH, SearchResults } from './search-results.js';
import { createElement as h, useEffect, useMemo, useRef, useState } from 'react';
import {
  Button, EmptyState, Loading, Page, Stack, Text, Toolbar, ToolbarButton, ToolbarSpacer,
} from '@plugin-host/ui';
import { getApi } from '../lib/host.js';
import { UPLOAD_LIMIT, createClient } from '../lib/client.js';
import { PhoneUploadButton, UPLOAD_BUTTON_ROOM } from './phone-upload.js';
import { errorText } from '../lib/errors.js';
import { formatSize } from '../lib/format.js';
import { deleteEntry, renameEntry } from '../lib/files.js';
import { baseName, cleanName, joinPath, normalizePath, parentPath } from '../lib/paths.js';
import { planUpload } from '../lib/save.js';
import { connectionMessage, useConnection } from './connection-ui.js';
import { BrowserList, browserBar, useBrowser } from './browser.js';
import { SharesView } from './shares-page.js';
import { NewMenu } from './new-menu.js';
import { AppShell, MenuButton, useSharedFolders } from './app-shell.js';
import { setActive as setPlayerActive } from '../lib/player.js';
import { useNetworkFolders } from '../lib/mounts.js';
import { isInside } from '../lib/projects.js';
import { STATUS_HEIGHT, DriveStatus, useUsage } from './status-bar.js';
import { PAGE_ID, SECTIONS, editPath, openRoute, pagePath, parseRoute, viewPath } from '../lib/routes.js';
import { canPreview, paneAction, PANE_LIST, previewKind } from '../lib/preview.js';
import { hasUnsaved, keepAsking, mayLeave } from '../lib/leave.js';
import { Divider, FilePane, useListWidth, useWidth } from './file-pane.js';
import { keyIntent, neighbour } from '../lib/browse.js';
import { useFileActions } from './file-actions.js';
import { askSign } from '../lib/pdf-sign-request.js';
import { askRetouch } from '../lib/retouch-request.js';
import { FullView, useAhead } from './full-view.js';
import { projectAction, projectButton, useFolderProject } from './folder-project.js';
import { forgetSyncedPaths, reasonText, syncedFolder, useSync } from '../lib/sync.js';
import { HelpView } from './help-view.js';
import { PeopleView } from './people-page.js';
import { SyncView } from './sync-view.js';
import { TagsView } from './tags-page.js';
import { TagChips } from './tag-chips.js';
import { tagError, useFolderTags, useTags } from '../lib/tags.js';
import { documentName, drawingName, isEditable, isMarkdown, markdownName, sheetName, textName } from '../lib/documents.js';

export { PAGE_ID, pagePath };
const NARROW = '(max-width: 640px)';
const TIGHT = '(max-width: 1100px)';   // the toolbar has no room for another label
// Under this width the list has no columns: date and size go under the name, which keeps its room
// (half a screen, a small window). Tags, size and date take about 360 px.
export const COLUMNS_MIN = 720;

/** `active` is false while the page is kept loaded and the user is in another app. */
export function FilesPage({ path = '', active = true, headerPress, menuTick }) {
  const api = getApi();
  const connection = useConnection(api);
  const client = useMemo(() => (connection.conn ? createClient(api, connection.conn.origin) : null), [connection.conn?.origin]);
  if (connection.status !== 'connected' || !client) {
    const t = api.i18n.t;
    if (connection.status === 'loading') return h(Page, null, h(Loading, { label: t('connect.checking') }));
    const m = connectionMessage(t, connection);
    const canConnect = ['disconnected', 'expired', 'error'].includes(connection.status);
    return h(Page, null, h(EmptyState, {
      icon: 'cloud', title: m.title, description: m.text,
      actions: canConnect ? h(Button, { icon: 'cloud', onClick: () => void connection.connect() }, t(connection.status === 'expired' ? 'connect.again' : 'connect.button'))
        : connection.status === 'waiting' ? h(Button, { variant: 'secondary', onClick: () => connection.cancel() }, t('common.cancel')) : null,
    }));
  }
  return h(App, { api, client, connection, path, active, headerPress, menuTick });
}

/** The menu on the left, the place on the right. */
function App({ api, client, connection, path, active, headerPress, menuTick }) {
  useShellEvents(headerPress, menuTick);
  const narrow = useNarrow(NARROW);
  const route = useMemo(() => parseRoute(path), [path]);
  const [reloadKey, setReloadKey] = useState(0);
  const uploadRef = useRef(null);
  const [listing, setListing] = useState(null);       // the folder's: the space is asked again with it
  const [menu, setMenu] = useState(false);
  const sharedFolders = useSharedFolders(api, reloadKey);
  const sharedPaths = useMemo(() => new Set(sharedFolders.map((folder) => folder.path)), [sharedFolders]);
  useEffect(() => setMenu(false), [path]);
  const lead = narrow ? h(MenuButton, { key: 'menu', api, onClick: () => setMenu(true) }) : null;
  const changed = () => setReloadKey((k) => k + 1);
  // The search box looks through all of Drive with konbi's service; without it, it filters.
  const [canSearch, setCanSearch] = useState(false);
  useEffect(() => { let live = true; projectsClient(api).then((s) => { if (live) setCanSearch(!!s); }); return () => { live = false; }; }, [api]);
  const bulkMove = useRef(null);                        // the list's: a ticked row takes the others along
  // Coming back to the page: list again, files may have changed meanwhile.
  useEffect(() => setPlayerActive(active), [active]);      // the player takes the page nowhere while away
  const seen = useRef(active);
  const left = useRef(0);
  useEffect(() => {
    // Back from another app: reload only after a real absence, and the lists stay drawn meanwhile.
    if (active && !seen.current && Date.now() - left.current > 30000) changed();
    if (!active && seen.current) left.current = Date.now();
    seen.current = active;
  }, [active]);
  // Drag and drop onto a folder: move there (SPEC F11). A selected item that moves
  // is followed to its new place.
  const move = async (source, folder) => {
    if (!moveTarget(source, folder)) return;
    if (bulkMove.current?.(source, folder)) return;
    // The open file (or its folder) is about to move: unsaved changes first.
    if (route.kind === 'files' && (route.target === source || route.target.startsWith(source + '/')) && !(await mayLeave())) return;
    try {
      const to = await moveInto(api, client, { path: source, name: baseName(source) }, folder);
      if (!to) return;
      const name = baseName(to);
      api.toast.success(api.i18n.t('move.done', { name, folder: folder === '/' ? api.i18n.t('browser.home') : folder.split('/').pop() }));
      if (route.kind === 'files' && (route.target === source || route.target.startsWith(source + '/'))) void openRoute(api, pagePath(to + route.target.slice(source.length)));
    } catch (err) {
      keepAsking();
      api.toast.error(isFixedFolder(source, err) ? api.i18n.t('move.shared', { name: source.split('/').pop() }) : errorText(api.i18n.t, err));
    }
    changed();
  };
  // Drag and drop onto a tag of the menu (F42): the item, or everything ticked, takes it.
  const tagDropped = async (source, tag) => {
    const paths = bulkMove.picked?.(source) || [source];
    try {
      const out = await (await projectsClient(api)).applyTags({ paths, add: [tag.id] });
      if (out?.error) api.toast.error(tagError(api.i18n.t, out.error));
      else api.toast.success(api.i18n.t('labels.added', { count: paths.length, name: tag.name }));
    } catch { api.toast.error(api.i18n.t('labels.error.other')); }
    changed();
  };
  const upload = async () => {
    if (route.kind === 'files') { uploadRef.current?.(); return; }
    // From the link lists: upload to Home, then show it.
    const result = await api.ui.openDialog({ title: api.i18n.t('upload.title', { folder: api.i18n.t('browser.home') }), slot: 'plugin-dialog', width: 560, extraProps: { view: 'upload', folder: '/' } });
    changed();
    if (result?.uploaded) void openRoute(api, '');
  };
  // Admin settings: the document editor and the PDF service.
  const [config, setConfig] = useState(null);
  useEffect(() => { Promise.resolve(api.config?.get?.()).then((c) => setConfig(c || {})).catch(() => setConfig({})); }, []);
  const usage = useUsage(api, listing, reloadKey);
  const tags = useTags(api, reloadKey);
  const main = route.kind === 'view' || route.kind === 'edit'
    ? (config === null ? null : h(FullView, { key: route.kind, api, client, connection, path: route.target, kind: route.kind, config, narrow, lead, onChanged: changed, reloadKey }))
    : route.kind === 'help'
    ? h(HelpView, { api, config: config || {}, username: connection.conn?.username, lead })
    : route.kind === 'sync'
    ? h(SyncView, { api, lead, reloadKey, onChanged: changed })
    : route.kind === 'people'
    ? h(PeopleView, { api, connection, lead, reloadKey, onChanged: changed })
    : route.kind === 'tags'
    ? h(TagsView, { api, id: route.id, tags, narrow, lead, reloadKey, onChanged: changed })
    : route.kind === 'files'
    ? h(FilesBrowser, { tags, api, client, connection, target: route.target, narrow, active, uploadRef, onChanged: changed, onMove: move, appKey: reloadKey, lead, openMenu: () => setMenu(true), config, sharedPaths, sharedFolders, canSearch, bulkMove, usage, onListed: setListing })
    : h(SharesView, { api, client, connection, scope: route.kind === 'uploads' ? 2 : 1, selectedId: route.id, onChanged: changed, lead });
  return h(AppShell, { api, client, connection, route, narrow, reloadKey, onUpload: upload, onMove: move, onTagDrop: tagDropped, sharedFolders, menu, setMenu, usage, tags, onChanged: changed }, main);
}

/**
 * Where a page path points: a folder, or a file (then its folder, with the
 * file selected). Lists the target once; SFTPGo refuses to list a file.
 */
function usePlace(client, target) {
  const [place, setPlace] = useState({ folder: target, select: null, resolving: true });
  const folderRef = useRef(null);
  if (!place.resolving) folderRef.current = place.folder;
  useEffect(() => {
    let live = true;
    setPlace((p) => ({ ...p, resolving: true }));
    (async () => {
      try {
        // Going from file to file: the folder's listing already says it is one.
        const parent = target === '/' ? null : parentPath(target);
        if (parent !== null && parent === folderRef.current) {
          const known = (await client.list(parent)).find((e) => e.path === target && !e.isDir);
          if (known) { if (live) setPlace({ folder: parent, select: known.path, resolving: false }); return; }
        }
        await client.list(target);
        if (live) setPlace({ folder: target, select: null, resolving: false });
      } catch (err) {
        if (target !== '/') {
          try {
            const parent = parentPath(target);
            const hit = (await client.list(parent)).find((e) => e.name === baseName(target) && !e.isDir);
            // A file: its folder with it selected. Gone (renamed, deleted, an old
            // link): its folder, rather than an error.
            if (live) { setPlace({ folder: parent, select: hit ? hit.path : null, resolving: false }); return; }
          } catch { /* fall through: show the first error */ }
        }
        if (live) setPlace({ folder: target, select: null, resolving: false });
      }
    })();
    return () => { live = false; };
  }, [client, target]);
  return place;
}


function FilesBrowser({ api, client, connection, target, narrow, active = true, uploadRef, onChanged, lead = null, openMenu, config = null, onMove, appKey, sharedPaths = new Set(), sharedFolders = [], canSearch = false, bulkMove = null, usage = null, onListed, tags = { available: false, tags: [], groups: [] } }) {
  const t = api.i18n.t;
  const place = usePlace(client, target);
  const folder = place.folder;
  const [reloadKey, setReloadKey] = useState(0);
  const [filterOpen, setFilterOpen] = useState(false);
  const [sort, chooseSort] = useSort(api);
  const browser = useBrowser({ api, client, path: folder, reloadKey: reloadKey + (appKey || 0) * 1000, onError: connection.report, sort });
  const sharedRoot = [...sharedPaths].find((s) => folder === s || folder.startsWith(`${s}/`)) ?? null;
  // A network folder (F23) is added and removed in Settings, not renamed or deleted here.
  const networkFolders = useNetworkFolders(api, appKey);
  const networkRoot = networkFolders.has(folder);
  const inNetwork = [...networkFolders].some((p) => isInside(folder, p));
  useEffect(() => { onListed?.(browser.entries); }, [browser.entries]);   // files may have changed
  // Shared and network folders have their own sections of the menu: not among one's own.
  const own = (entry) => !sharedPaths.has(entry.path) && !networkFolders.has(entry.path);
  const visibleBrowser = sharedPaths.size || networkFolders.size ? {
    ...browser,
    entries: browser.entries.filter(own),
    shown: browser.shown.filter(own),
  } : browser;

  const selected = useMemo(() => {
    const hit = place.select && visibleBrowser.entries.find((e) => e.path === place.select);
    return hit ? new Map([[hit.path, hit]]) : new Map();
  }, [place.select, visibleBrowser.entries]);
  const file = [...selected.values()][0] ?? null;
  // The reading pane (F19): there is room, and the selected file has a preview or an editor.
  // An open file with unsaved changes stays, whatever happens to the window or the list.
  const [roomRef, room] = useWidth();
  const kept = useRef(null);
  const paneFile = (file && paneAction(file) && (room >= PANE_LIST.both || hasUnsaved()) ? file : null) || (hasUnsaved() ? kept.current : null);
  kept.current = paneFile;
  const rowsOnly = !!paneFile || (room > 0 && room < COLUMNS_MIN);   // rows without columns
  const [listWidth, setListWidth] = useListWidth(api, room);
  const [dragging, setDragging] = useState(false);
  const slim = narrow || !!paneFile;                    // the list's bar has little room
  const [, redraw] = useState(0);

  /** Move the tab: the host updates the URL and hands us the new path. */
  const go = async (path) => {
    if (!(await openRoute(api, pagePath(path)))) api.toast.error(t('files.cantNavigate'));
  };
  const actions = useFileActions({
    api, client, connection,
    open: async (to) => { await go(to); },
    gone: async (to) => { await go(to); },
    changed: () => reload(),
    // Network folders (F23) carry no tags.
    canTag: (e) => tags.available && ![...networkFolders].some((p) => isInside(e.path, p)),
    allTags: tags,
  });
  const { busy, run, unsaved, compress, share, people } = actions;
  const tagsOf = useFolderTags(api, place.resolving ? null : folder, tags, reloadKey + (appKey || 0) * 1000);
  const taggable = tags.available && !inNetwork && !networkRoot;
  const reload = () => { setReloadKey((k) => k + 1); onChanged?.(); };
  useEffect(() => { if (uploadRef) uploadRef.current = () => void openUpload(); });

  // Files dragged in from the computer go up into the folder in view, or into the folder row they
  // are dropped on. The webmail's file-drop overlay steps aside for this page (takesFiles in setPages).
  const [fileOver, setFileOver] = useState(false);
  const dropFiles = (target, e) => {
    const taken = takeDrop(e.dataTransfer, droppedEntries);          // now: the drop's data goes with the event
    if (!taken.entries && !taken.files.length) return;
    const into = typeof target === 'string' ? target : folder;
    const name = into === '/' ? t('browser.home') : baseName(into);
    void run('upload', async () => {
      api.toast.info(t('upload.sending', { folder: name }));
      const out = await sendDrop(client, into, taken);
      if (out.sent) api.toast.success(t('upload.sent', { count: out.sent, folder: name }));
      if (out.failed.length) { connection.report?.(out.failed[0]); api.toast.error(errorText(t, out.failed[0])); }
    });
  };
  const pageDrop = {
    onDragOver: (e) => { if (!isFileDrag(e) || busy) return; e.preventDefault(); e.dataTransfer.dropEffect = 'copy'; setFileOver(true); },
    onDragLeave: (e) => { if (!e.currentTarget.contains(e.relatedTarget)) setFileOver(false); },
    onDrop: (e) => { if (!isFileDrag(e)) return; e.preventDefault(); setFileOver(false); if (!busy) dropFiles(null, e); },
  };

  // The upload button opens a dialog, which also takes drops (upload-dialog.js).
  const openUpload = () => run('upload', async () => {
    await api.ui.openDialog({ title: t('upload.title', { folder: folder === '/' ? t('browser.home') : baseName(folder) }), slot: 'plugin-dialog', width: 560, extraProps: { view: 'upload', folder } });
    reload(); // always: the dialog may be closed from the host (Esc, ×) with no result
  });

  const newFolder = () => run('folder', async () => {
    const answer = await api.ui.prompt({
      title: t('save.newFolder'), confirmLabel: t('save.create'), cancelLabel: t('common.cancel'),
      fields: [{ name: 'name', label: t('save.folderName'), placeholder: t('save.folderName'), required: true }],
    });
    const raw = String(answer?.name ?? '').trim();
    if (!raw) return;
    await go(await client.mkdir(joinPath(folder, cleanName(raw))));
    onChanged?.();
  });

  // New document: name it, then open it in the editor, which creates the file.
  const newDocument = () => run('document', async () => {
    const answer = await api.ui.prompt({
      title: t('editor.newTitle'), confirmLabel: t('save.create'), cancelLabel: t('common.cancel'),
      fields: [{ name: 'name', label: t('editor.newName'), placeholder: t('editor.newPlaceholder'), required: true }],
    });
    if (answer?.name == null) return;
    const dest = await planUpload(client, folder, cleanName(documentName(answer.name, t('editor.newPlaceholder'))));
    await openRoute(api, editPath(dest));
  });
  // New spreadsheet: same flow, a .xlsx file opened in konbi sheet.
  const newSheet = () => run('sheet', async () => {
    const answer = await api.ui.prompt({
      title: t('sheet.newTitle'), confirmLabel: t('save.create'), cancelLabel: t('common.cancel'),
      fields: [{ name: 'name', label: t('editor.newName'), placeholder: t('sheet.newPlaceholder'), required: true }],
    });
    if (answer?.name == null) return;
    const dest = await planUpload(client, folder, cleanName(sheetName(answer.name, t('sheet.newPlaceholder'))));
    await openRoute(api, editPath(dest));
  });
  // New whiteboard: same flow, a .excalidraw file opened in konbi draw.
  const newDrawing = () => run('drawing', async () => {
    const answer = await api.ui.prompt({
      title: t('draw.newTitle'), confirmLabel: t('save.create'), cancelLabel: t('common.cancel'),
      fields: [{ name: 'name', label: t('editor.newName'), placeholder: t('draw.newPlaceholder'), required: true }],
    });
    if (answer?.name == null) return;
    const dest = await planUpload(client, folder, cleanName(drawingName(answer.name, t('draw.newPlaceholder'))));
    await openRoute(api, editPath(dest));
  });
  const newMarkdown = () => run('markdown', async () => {
    const answer = await api.ui.prompt({
      title: t('md.newTitle'), confirmLabel: t('save.create'), cancelLabel: t('common.cancel'),
      fields: [{ name: 'name', label: t('editor.newName'), placeholder: t('md.newPlaceholder'), required: true }],
    });
    if (answer?.name == null) return;
    const dest = await planUpload(client, folder, cleanName(markdownName(answer.name, t('md.newPlaceholder'))));
    await openRoute(api, editPath(dest));
  });
  // New text or code file: created empty, then opened in the text editor.
  const newText = () => run('text', async () => {
    const answer = await api.ui.prompt({
      title: t('text.newTitle'), confirmLabel: t('save.create'), cancelLabel: t('common.cancel'),
      fields: [{ name: 'name', label: t('text.newName'), placeholder: t('text.newPlaceholder'), required: true }],
    });
    if (answer?.name == null) return;
    const name = cleanName(textName(answer.name, (n) => previewKind(n) === 'text', t('text.newPlaceholder')));
    const dest = await planUpload(client, folder, name);
    await client.upload(dest, new Uint8Array(0));
    onChanged?.();
    await openRoute(api, (isMarkdown({ name: dest }) ? editPath : viewPath)(dest));
  });
  const edit = (entry) => void openRoute(api, editPath(entry.path));
  const view = (entry) => void openRoute(api, viewPath(entry.path));

  // Beside the pane, clicking the open file again keeps it, as in Mail. Without room for
  // the pane (phones), a click opens the file full size.
  const hasPane = !room || room >= PANE_LIST.both;
  const select = (entry) => {
    if (!hasPane) { void openRoute(api, (paneAction(entry) === 'edit' ? editPath : viewPath)(entry.path)); return; }
    if (paneFile?.path !== entry.path) void go(file?.path === entry.path ? folder : entry.path);
  };
  // The pane's ×, also when the address already moved on (the browser's Back button).
  const closePane = async () => {
    if (!(await mayLeave())) return;
    kept.current = null; redraw((n) => n + 1);
    await go(folder);
  };
  // Beside the pane: ↑ and ↓ go through the files, Escape closes it.
  const aimed = useRef(null);                           // asked for, not yet shown
  if (aimed.current === place.select) aimed.current = null;
  const listRef = useRef(null);
  const keys = useRef(null);
  keys.current = active && paneFile ? (event) => {
    const intent = keyIntent(event);
    if (intent === 'close') { event.preventDefault(); void closePane(); return; }
    if (intent !== 'up' && intent !== 'down') return;
    event.preventDefault();
    const next = neighbour(visibleBrowser.shown, aimed.current ?? paneFile.path, intent === 'up' ? -1 : 1);
    if (!next) return;
    aimed.current = next.path;
    const row = [...(listRef.current?.querySelectorAll('[data-drag-path]') ?? [])].find((el) => el.getAttribute('data-drag-path') === next.path)?.firstElementChild;
    row?.focus(); row?.scrollIntoView?.({ block: 'nearest' });
    void go(next.path).then(() => { if (hasUnsaved()) aimed.current = null; });   // stayed
  } : active ? (event) => {
    // No pane: J/K and ↑/↓ move the focus through the rows; Enter opens what has it.
    const intent = keyIntent(event);
    if (intent !== 'up' && intent !== 'down') return;
    const rows = [...(listRef.current?.querySelectorAll('[data-drag-path]') ?? [])].map((el) => el.firstElementChild).filter(Boolean);
    if (!rows.length) return;
    event.preventDefault();
    const at = rows.findIndex((el) => el.contains(document.activeElement));
    const to = at < 0 ? (intent === 'down' ? 0 : rows.length - 1) : Math.max(0, Math.min(rows.length - 1, at + (intent === 'up' ? -1 : 1)));
    rows[to].focus(); rows[to].scrollIntoView?.({ block: 'nearest' });
  } : null;
  useEffect(() => {
    const onKey = (e) => keys.current?.(e);
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, []);
  // The keys only reach this page when its frame has the focus: it goes to the list when the page loads
  // and each time it comes into view, unless something there already has it.
  const rightColumn = useRef(null);
  const watched = useRef({ el: null, watch: null });
  const takeFocus = useRef(null);
  takeFocus.current = () => {
    const el = rightColumn.current, now = document.activeElement;
    if (el && active && (!now || now === document.body || now === document.documentElement)) el.focus({ preventScroll: true });
  };
  useEffect(() => {                       // each render: the list may only now be there
    takeFocus.current();
    const el = rightColumn.current;
    if (el && watched.current.el !== el && typeof IntersectionObserver !== 'undefined') {
      watched.current.watch?.disconnect();
      const watch = new IntersectionObserver((seen) => { if (seen.some((x) => x.isIntersecting)) takeFocus.current(); });
      watch.observe(el);
      watched.current = { el, watch };
    }
  });
  useEffect(() => () => watched.current.watch?.disconnect(), []);
  // As in Mail: "/" (or Ctrl+E) goes to the search box. On a narrow page it is opened first.
  const toSearch = useRef(null);
  const refreshRef = useRef(null);
  refreshRef.current = () => { client.forget(); reload(); };   // asks SFTPGo again; what is shown stays until the answers come
  const tickAll = useRef(null);                       // Ctrl+A: every row listed
  toSearch.current = () => {
    const focus = () => { const field = document.querySelector('[data-search-input]'); field?.focus(); field?.select?.(); return !!field; };
    if (!focus() && slim) { setFilterOpen(true); setTimeout(focus, 30); }
  };
  useEffect(() => {
    const onKey = (e) => {
      if (!active) return;
      const typing = /^(INPUT|TEXTAREA|SELECT)$/.test(e.target?.tagName ?? '') || e.target?.isContentEditable;
      const plain = !e.ctrlKey && !e.metaKey && !e.altKey;
      if ((e.ctrlKey || e.metaKey) && !e.shiftKey && !e.altKey && e.key.toLowerCase() === 'a' && !typing) { if (tickAll.current) { e.preventDefault(); tickAll.current(); } return; }
      if (e.key.toLowerCase() === 'r' && plain && !e.shiftKey && !typing && !e.repeat) { e.preventDefault(); refreshRef.current?.(); return; }   // refresh in place
      if ((e.key === '/' && plain && !typing) || ((e.ctrlKey || e.metaKey) && !e.shiftKey && !e.altKey && e.key.toLowerCase() === 'e')) { e.preventDefault(); toSearch.current?.(); }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [active]);
  tickAll.current = !paneFile && visibleBrowser.shown.length ? () => selection.all(visibleBrowser.shown) : null;
  useAhead(client, visibleBrowser.shown, paneFile?.path ?? null);
  // Projects (F17): "Create project" on a folder that isn't in one, else its project.
  const project = useFolderProject(api, place.resolving ? null : folder, reloadKey + (appKey || 0) * 1000);
  const tight = useNarrow(TIGHT);
  // Sync (F33): "Sync with my devices" for my own folders, when the server has it.
  const sync = useSync(api, reloadKey + (appKey || 0) * 1000);
  const syncing = syncedFolder(sync.state, folder);
  // Share with people (F34): my own folders, or one given to me that I may share on.
  const givenShare = sharedFolders.find((f) => f.path === folder && f.id);
  const peopleOk = folder !== '/' && !networkRoot && !inNetwork && (givenShare ? !!givenShare.id : !sharedRoot);
  const syncable = sync.available && folder !== '/' && !sharedRoot && !inNetwork && !networkRoot;
  const toggleSync = () => run('folder-menu', async () => {
    const service = await projectsClient(api);
    const out = syncing ? await service.removeSyncFolder(syncing.id) : await service.addSyncFolder(folder);
    if (out?.error) api.toast.error(reasonText(t, out.error));
    else { api.toast.success(t(syncing ? 'sync.stopped' : 'sync.started', { name: baseName(folder) })); sync.reload(); forgetSyncedPaths(); onChanged?.(); }
  });

  // One "New" button for everything that can be created here.
  const newMenu = (trigger) => h(NewMenu, {
    label: t('new.button'), trigger,
    items: [
      { id: 'folder', icon: 'folder-plus', color: 'color-mix(in srgb, var(--color-warning) 80%, transparent)', label: t('new.folder'), onSelect: () => void newFolder() },
      { id: 'document', icon: 'file-text', color: 'color-mix(in srgb, var(--color-chart-1) 80%, transparent)', label: t('new.document'), onSelect: () => void newDocument() },
      { id: 'sheet', icon: 'table', color: 'color-mix(in srgb, var(--color-chart-2) 80%, transparent)', label: t('new.sheet'), onSelect: () => void newSheet() },
      { id: 'markdown', icon: 'markdown', color: 'color-mix(in srgb, var(--color-chart-3) 80%, transparent)', label: t('new.markdown'), onSelect: () => void newMarkdown() },
      { id: 'text', icon: 'file-code', color: 'color-mix(in srgb, var(--color-info) 80%, transparent)', label: t('new.text'), onSelect: () => void newText() },
      { id: 'whiteboard', icon: 'brush', color: 'color-mix(in srgb, var(--color-chart-5) 80%, transparent)', label: t('new.whiteboard'), onSelect: () => void newDrawing() },
    ],
  });

  // The folder's own actions; beside the pane, deleting it is in the menu too.
  const folderItems = (withDelete) => [
    { id: 'share', icon: 'share', label: t('files.shareFolder'), onSelect: () => void share({ path: folder, name: baseName(folder), isDir: true }) },
    ...(taggable && !sharedRoot ? [{ id: 'tags', icon: 'tag', label: t('labels.menu'), onSelect: () => void actions.tags(here) }] : []),
    ...(peopleOk ? [{ id: 'people', icon: 'users', label: t('people.menu'), onSelect: () => void people({ path: folder, name: baseName(folder), isDir: true }, givenShare?.id) }] : []),
    { id: 'zip', icon: 'archive', label: t('zip.compressFolder'), onSelect: () => void compress({ path: folder, name: baseName(folder), isDir: true }) },
    // The open file moves with its folder: unsaved changes first.
    ...(syncable || syncing ? [{ id: 'sync', icon: 'refresh', label: syncing ? t('sync.stopThis') : t('sync.startThis'), onSelect: () => void toggleSync() }] : []),
    ...(networkRoot ? [] : [{ id: 'rename', icon: 'pencil', label: t('files.renameFolder'), onSelect: () => { if (!unsaved()) void renameFolder(); } }]),
    ...(withDelete && !networkRoot ? [{ id: 'delete', icon: 'trash', label: t('files.deleteFolder'), danger: true, separated: true, onSelect: () => { if (!unsaved()) void deleteFolder(); } }] : []),
  ];

  // Rename or delete the folder being shown, from its own page.
  const here = { path: folder, name: baseName(folder), isDir: true };
  const renameFolder = () => run('folder-menu', async () => { const to = await renameEntry(api, client, here); if (to) { onChanged?.(); await go(to); } });
  const deleteFolder = () => run('folder-menu', async () => {
    if (await deleteEntry(api, client, here)) { api.toast.success(t('files.deleted', { name: here.name })); onChanged?.(); await go(parentPath(folder)); }
  });

  // Several items (F25): ticked rows, with a bar of their own.
  const selection = useSelection(folder, visibleBrowser.entries);
  const bulk = useBulkActions({
    api, client, connection, folder, changed: () => reload(),
    // The open file went with them: back to the folder.
    moved: (entries) => { selection.clear(); if (file && entries.some((e) => e.path === file.path)) { kept.current = null; void go(folder); } },
  });
  useEffect(() => {
    if (!bulkMove) return undefined;
    bulkMove.current = (source, to) => {
      if (selection.picked.length < 2 || !selection.marked.has(source)) return false;
      void bulk.moveTo(selection.picked, to);
      return true;
    };
    // Dragged onto a tag: the ticked ones go together.
    bulkMove.picked = (source) => (selection.marked.has(source) ? selection.picked.map((x) => x.path) : null);
    return () => { bulkMove.current = null; bulkMove.picked = null; };
  });

  // What can be done with the selected file: in the list's bar, or on top of the pane.
  const fileActions = (small, retouch) => actions.buttons(file, small, false, retouch);

  // The box searches all of Drive (F28): its results take the list's place.
  const searching = canSearch && browser.filter.trim().length >= MIN_SEARCH;
  useEffect(() => { setFilterOpen(false); }, [folder]);
  const boxLabel = t(canSearch ? 'search.title' : 'browser.filter');
  let toolbar;
  if (selection.picked.length) {
    toolbar = h(SelectionBar, { api, selection, actions: bulk, shown: visibleBrowser.shown, lead, small: slim || tight, slim, labels: taggable ? { all: tags, changed: reload } : null, image: {
      busy: actions.busy === 'image',
      tool: (entry, tool) => { if (!unsaved()) void actions.imageTools(entry, tool); },
      retouch: (entry, tool) => { if (!unsaved()) { askRetouch(entry.path, tool); selection.clear(); select(entry); } },
    }, pdf: {
      shrink: (entry) => { if (!unsaved()) void actions.shrink(entry); },
      extract: (entry) => { if (!unsaved()) void actions.extractPdf(entry, config?.drawUrl || ''); },
      rotate: (entry) => { if (!unsaved()) void actions.rotatePdf(entry, config?.drawUrl || ''); },
      sign: (entry) => { askSign(entry.path); selection.clear(); select(entry); },
    } });
  } else if (file && !paneFile) {
    toolbar = h(Toolbar, null,
      lead,
      h(ToolbarButton, { icon: 'x', label: t('files.clearSelection'), compact: true, onClick: () => void go(folder) }),
      narrow ? null : h(Text, { weight: 'medium', truncate: true }, file.name),
      h(ToolbarSpacer, null),
      canPreview(file) ? h(ToolbarButton, { icon: 'eye', label: t('view.open'), compact: narrow, onClick: () => view(file) }) : null,
      isEditable(file) ? h(ToolbarButton, { icon: 'file-pencil', label: t('editor.edit'), compact: narrow, onClick: () => edit(file) }) : null,
      fileActions(narrow, (entry, tool) => { askRetouch(entry.path, tool); view(entry); }));
  } else if (slim && filterOpen) {
    // Phones, and beside the pane: the filter takes the whole bar while it's open.
    toolbar = h(Toolbar, null,
      lead,
      browserBar({ api, browser, path: folder, onNavigate: (p) => void go(p), sharedRoot, boxLabel })[1],
      h(ToolbarButton, { icon: 'x', label: t('common.close'), compact: true, onClick: () => { browser.setFilter(''); setFilterOpen(false); } }));
  } else if (paneFile) {
    const link = projectAction({ api, project });
    toolbar = h(Toolbar, null,
      browserBar({ api, browser, path: folder, onNavigate: (p) => void go(p), sharedRoot })[0],
      h(ToolbarSpacer, null),
      h(ToolbarButton, { key: 'filter', icon: 'search', label: boxLabel, compact: true, onClick: () => setFilterOpen(true) }),
      newMenu((m) => h(ToolbarButton, { icon: 'plus', label: t('new.button'), compact: true, busy: ['document', 'sheet', 'drawing', 'folder', 'text'].includes(busy), onClick: m.toggle })),
      h(NewMenu, {
        label: t('files.folderActions'),
        trigger: (m) => h(ToolbarButton, { icon: 'dots', label: t('files.folderActions'), compact: true, busy: ['upload', 'zip', 'share', 'people', 'folder-menu'].includes(busy), disabled: !!busy, onClick: m.toggle }),
        items: [
          { id: 'upload', icon: 'upload', label: t('files.upload'), onSelect: () => void openUpload() },
          ...(link ? [{ id: 'project', icon: 'layout-kanban', label: link.label, onSelect: link.open }] : []),
          ...(folder !== '/' ? folderItems(true) : []),
        ],
      }));
  } else {
    const [crumbs, filter] = browserBar({ api, browser, path: folder, onNavigate: (p) => void go(p), sharedRoot, boxLabel });
    // On a phone the webmail's header is this bar (lib/shell-header.js): ☰, the folder's
    // name, up, search, and everything else in its ⋮.
    const folderMenu = folder !== '/' ? h(NewMenu, { label: t('files.folderActions'), items: folderItems(false) }) : null;
    toolbar = h(ShellBar, {
      on: narrow, title: folder === '/' ? t('app.home') : baseName(folder), lead: 'menu', onMenu: openMenu, bar: Toolbar,
      actions: [
        h(ToolbarButton, { icon: 'search', label: boxLabel, onClick: () => setFilterOpen(true) }),
        folder !== '/' ? h(ToolbarButton, { icon: 'arrow-up', label: t('files.up'), onClick: () => void go(parentPath(folder)) }) : null,
        h(ToolbarButton, { icon: 'refresh', label: t('files.refresh'), onClick: () => refreshRef.current?.() }),
        newMenu(() => null),
        projectAction({ api, project }) ? { props: { items: [{ icon: 'layout-kanban', label: projectAction({ api, project }).label, onSelect: projectAction({ api, project }).open }] } } : null,
        folderMenu,
        folder !== '/' && !networkRoot ? { props: { items: [{ icon: 'trash', label: t('files.deleteFolder'), danger: true, onSelect: () => void deleteFolder() }] } } : null,
      ],
    },
      lead,
      crumbs,
      h(ToolbarSpacer, null),
      slim ? h(ToolbarButton, { key: 'filter', icon: 'search', label: boxLabel, compact: true, onClick: () => setFilterOpen(true) }) : filter,
      projectButton({ api, project, compact: slim || tight }),
      // Phones have the round button at the bottom right instead.
      narrow ? null : h(ToolbarButton, { icon: 'refresh', label: t('files.refresh'), compact: true, onClick: () => refreshRef.current?.() }),
      narrow ? null : h(ToolbarButton, { icon: 'upload', label: t('files.upload'), compact: slim, onClick: () => void openUpload() }),
      newMenu((m) => h(ToolbarButton, { icon: 'plus', label: t('new.button'), compact: slim, busy: ['document', 'sheet', 'drawing', 'folder', 'text'].includes(busy), onClick: m.toggle })),
      folder !== '/' ? h(NewMenu, {
        label: t('files.folderActions'),
        trigger: (m) => h(ToolbarButton, { icon: 'dots', label: t('files.folderActions'), compact: true, busy: ['zip', 'share', 'people', 'folder-menu'].includes(busy), disabled: !!busy, onClick: m.toggle }),
        items: folderItems(false),
      }) : null,
      folder !== '/' && !networkRoot ? h(ToolbarButton, { icon: 'trash', label: t('files.deleteFolder'), compact: true, disabled: !!busy, onClick: () => void deleteFolder() }) : null)

  }

  const empty = h(EmptyState, {
    icon: 'upload', title: t('browser.empty'), description: t('files.uploadHint'),
    actions: [
      h(Button, { key: 'upload', size: 'sm', icon: 'upload', onClick: () => void openUpload() }, t('files.upload')),
      h('span', { key: 'new' }, newMenu((m) => h(Button, { size: 'sm', variant: 'secondary', icon: 'plus', onClick: m.toggle }, t('new.button')))),
    ],
  });

  // Phones: upload from the bottom right, unless a file is selected (its actions come first).
  const phoneUpload = narrow && !file;
  const list = h(Page, { flush: true },
    toolbar,
    searching ? h(SearchResults, { api, client, query: browser.filter, folder, here: visibleBrowser.entries, narrow, compact: rowsOnly })
    : place.resolving && !visibleBrowser.entries.length ? h(Loading, { label: t('browser.loading') }) : h(BrowserList, {
      api, browser: visibleBrowser, mode: 'manage', selected, columns: !paneFile, compact: rowsOnly, empty, onMove, onFiles: dropFiles,
      isDisabled: () => false,
      onNavigate: (p) => void go(p),
      onToggle: select,
      marked: selection.marked,
      onMark: selection.toggle,
      onMarkAll: selection.all,
      sort,
      onSort: chooseSort,
      tagsOf,
      tagColumn: tags.available,
    }),
    phoneUpload ? h('div', { 'aria-hidden': true, style: { height: UPLOAD_BUTTON_ROOM } }) : null);

  // The same elements with and without the pane, so opening it keeps the list as it was.
  // The list scrolls above the status bar, which stays in sight (F32).
  const statusBar = h(DriveStatus, { api, usage, entries: searching || browser.loading || browser.error ? null : visibleBrowser.entries, picked: searching ? [] : selection.picked, network: inNetwork });
  return h('div', { ref: roomRef, style: { display: 'flex', height: '100%', minHeight: 0 } },
    h('div', { key: 'list', ref: rightColumn, tabIndex: -1, style: { outline: 'none', display: 'flex', flexDirection: 'column', height: '100%', minWidth: 0, ...(paneFile ? { flex: 'none', width: listWidth } : { flex: 1 }) } },
      h('div', { ref: listRef, 'data-testid': 'drive-list', ...(searching ? {} : pageDrop),
        style: { flex: 1, minHeight: 0, overflow: 'auto', position: 'relative', ...(fileOver ? { outline: '2px dashed var(--color-primary)', outlineOffset: -4, borderRadius: 8 } : {}) } },
      list,
      fileOver ? h('div', { 'aria-hidden': true, style: { position: 'sticky', bottom: 12, display: 'flex', justifyContent: 'center', pointerEvents: 'none' } },
        h('span', { style: { background: 'var(--color-primary)', color: 'var(--color-primary-foreground, #fff)', borderRadius: 14, padding: '4px 14px', fontSize: 13, fontWeight: 500 } }, t('upload.dropOver', { folder: folder === '/' ? t('browser.home') : baseName(folder) }))) : null),
      statusBar),
    paneFile ? h(Divider, { key: 'divider', label: t('pane.resize'), width: listWidth, onResize: setListWidth, onDragging: setDragging }) : null,
    paneFile ? h('div', { key: 'pane', style: { flex: 1, minWidth: 0, minHeight: 0, display: 'flex', pointerEvents: dragging ? 'none' : undefined } },
      h(FilePane, { api, client, connection, tags: tagsOf.get(paneFile.path), file: paneFile, action: paneAction(paneFile), config, actions: fileActions(true), fileActions: actions, onChanged: reload, onClose: () => void closePane() })) : null,
    phoneUpload ? h(PhoneUploadButton, { key: 'upload', testid: 'drive-upload-button', above: STATUS_HEIGHT, label: t('files.upload'), disabled: !!busy, onClick: () => void openUpload() }) : null);
}
