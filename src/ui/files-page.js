// F6: the SFTPGo app (api.ui.setPages, slot "app-page"): a left menu
// (app-shell.js) and, on the right, a folder or a list of links. Every place
// has its own URL (lib/routes.js): /apps/drive/files/<folder>, or
// /<folder>/<file> to open a folder with that file selected. Moving around goes through api.ui.openPage, so
// Back, Forward, reload and bookmarks work. Upload (button or drop), new
// folder, refresh; on a file: download, attach to a new message, rename,
// delete, open in SFTPGo. Layout after Bulwark's Nextcloud plugin (AGPL-3.0).

import { isFixedFolder, moveTarget } from '../lib/dnd.js';
import { moveItem } from '../lib/shared.js';
import { extractFolderName, isZip, joinRelative, readZip, zipName } from '../lib/zip.js';
import { createElement as h, useEffect, useMemo, useRef, useState } from 'react';
import {
  Button, EmptyState, Loading, Page, Stack, Text, Toolbar, ToolbarButton, ToolbarSpacer,
} from '@plugin-host/ui';
import { getApi } from '../lib/host.js';
import { UPLOAD_LIMIT, createClient } from '../lib/client.js';
import { SftpgoError, errorText } from '../lib/errors.js';
import { formatSize } from '../lib/format.js';
import { attachable } from '../lib/attach.js';
import { attachToNewMessage, canDownload, deleteEntry, downloadToComputer, renameEntry } from '../lib/files.js';
import { baseName, cleanName, joinPath, normalizePath, parentPath } from '../lib/paths.js';
import { planUpload } from '../lib/save.js';
import { connectionMessage, useConnection } from './connection-ui.js';
import { BrowserList, browserBar, useBrowser } from './browser.js';
import { SharesView } from './shares-page.js';
import { NewMenu } from './new-menu.js';
import { AppShell, MenuButton } from './app-shell.js';
import { PAGE_ID, editPath, openRoute, pagePath, parseRoute, viewPath } from '../lib/routes.js';
import { canPreview, paneAction, PANE_LIST } from '../lib/preview.js';
import { hasUnsaved, keepAsking, mayLeave } from '../lib/leave.js';
import { Divider, FilePane, useListWidth, useWidth } from './file-pane.js';
import { isToolImage } from '../lib/images.js';
import { sizeChange } from './image-dialog.js';
import { projectAction, projectButton, useFolderProject } from './folder-project.js';
import { HelpView } from './help-view.js';
import { ViewerView } from './viewer-view.js';
import { documentName, drawingName, isEditable, markdownName, sheetName } from '../lib/documents.js';
import { EditorView } from './editor-view.js';
import { canConvert, convertRequest, createPdfClient, isPdf, resultName } from '../lib/pdf.js';

export { PAGE_ID, pagePath };
const NARROW = '(max-width: 640px)';
const TIGHT = '(max-width: 1100px)';   // the toolbar has no room for another label

function useNarrow(media = NARROW) {
  const query = typeof window !== 'undefined' && typeof window.matchMedia === 'function' ? window.matchMedia(media) : null;
  const [narrow, setNarrow] = useState(() => query?.matches ?? false);
  useEffect(() => {
    if (!query) return undefined;
    const on = () => setNarrow(query.matches);
    query.addEventListener?.('change', on);
    return () => query.removeEventListener?.('change', on);
  }, []);
  return narrow;
}

/** `active` is false while the page is kept loaded and the user is in another app. */
export function FilesPage({ path = '', active = true }) {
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
  return h(App, { api, client, connection, path, active });
}

/** The menu on the left, the place on the right. */
function App({ api, client, connection, path, active }) {
  const narrow = useNarrow();
  const route = useMemo(() => parseRoute(path), [path]);
  const [reloadKey, setReloadKey] = useState(0);
  const uploadRef = useRef(null);
  const [menu, setMenu] = useState(false);
  useEffect(() => setMenu(false), [path]);
  const lead = narrow ? h(MenuButton, { key: 'menu', api, onClick: () => setMenu(true) }) : null;
  const changed = () => setReloadKey((k) => k + 1);
  // Coming back to the page: list again, files may have changed meanwhile.
  const seen = useRef(active);
  useEffect(() => {
    if (active && !seen.current) changed();
    seen.current = active;
  }, [active]);
  // Drag and drop onto a folder: move there (SPEC F11). A selected item that moves
  // is followed to its new place.
  const move = async (source, folder) => {
    const to = moveTarget(source, folder);
    if (!to) return;
    // The open file (or its folder) is about to move: unsaved changes first.
    if (route.kind === 'files' && (route.target === source || route.target.startsWith(source + '/')) && !(await mayLeave())) return;
    const name = to.split('/').pop();
    try {
      await moveItem(api, client, source, to);
      api.toast.success(api.i18n.t('move.done', { name, folder: folder === '/' ? api.i18n.t('browser.home') : folder.split('/').pop() }));
      if (route.kind === 'files' && (route.target === source || route.target.startsWith(source + '/'))) void openRoute(api, pagePath(to + route.target.slice(source.length)));
    } catch (err) {
      keepAsking();
      api.toast.error(isFixedFolder(source, err) ? api.i18n.t('move.shared', { name: source.split('/').pop() }) : errorText(api.i18n.t, err));
    }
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
  const editorUrl = config === null ? null : (config.editorUrl || '');
  const main = route.kind === 'view'
    ? (config === null ? null : h(ViewerView, { key: route.target, api, client, connection, path: route.target, drawUrl: config.drawUrl || '', lead, onChanged: changed }))
    : route.kind === 'edit'
    ? (editorUrl === null ? null : h(EditorView, { key: route.target, api, client, connection, path: route.target, editorUrl, drawUrl: config.drawUrl || '', lead, onChanged: changed }))
    : route.kind === 'help'
    ? h(HelpView, { api, config: config || {}, username: connection.conn?.username, lead })
    : route.kind === 'files'
    ? h(FilesBrowser, { api, client, connection, target: route.target, narrow, uploadRef, onChanged: changed, onMove: move, appKey: reloadKey, lead, config })
    : h(SharesView, { api, client, connection, scope: route.kind === 'uploads' ? 2 : 1, selectedId: route.id, onChanged: changed, lead });
  return h(AppShell, { api, client, connection, route, narrow, reloadKey, onUpload: upload, onMove: move, menu, setMenu }, main);
}

/**
 * Where a page path points: a folder, or a file (then its folder, with the
 * file selected). Lists the target once; SFTPGo refuses to list a file.
 */
function usePlace(client, target) {
  const [place, setPlace] = useState({ folder: target, select: null, resolving: true });
  useEffect(() => {
    let live = true;
    setPlace((p) => ({ ...p, resolving: true }));
    (async () => {
      try {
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


function FilesBrowser({ api, client, connection, target, narrow, uploadRef, onChanged, lead = null, config = null, onMove, appKey }) {
  const t = api.i18n.t;
  const pdfUrl = config?.pdfUrl || '';
  const place = usePlace(client, target);
  const folder = place.folder;
  const [reloadKey, setReloadKey] = useState(0);
  const [busy, setBusy] = useState(null);
  const [filterOpen, setFilterOpen] = useState(false);
  const browser = useBrowser({ api, client, path: folder, reloadKey: reloadKey + (appKey || 0) * 1000, onError: connection.report });

  const selected = useMemo(() => {
    const hit = place.select && browser.entries.find((e) => e.path === place.select);
    return hit ? new Map([[hit.path, hit]]) : new Map();
  }, [place.select, browser.entries]);
  const file = [...selected.values()][0] ?? null;
  // The reading pane (F19): there is room, and the selected file has a preview or an editor.
  // An open file with unsaved changes stays, whatever happens to the window or the list.
  const [roomRef, room] = useWidth();
  const kept = useRef(null);
  const paneFile = (file && paneAction(file) && (room >= PANE_LIST.both || hasUnsaved()) ? file : null) || (hasUnsaved() ? kept.current : null);
  kept.current = paneFile;
  const [listWidth, setListWidth] = useListWidth(api, room);
  const [dragging, setDragging] = useState(false);
  const slim = narrow || !!paneFile;                    // the list's bar has little room
  const [, redraw] = useState(0);

  /** Move the tab: the host updates the URL and hands us the new path. */
  const go = async (path) => {
    if (!(await openRoute(api, pagePath(path)))) api.toast.error(t('files.cantNavigate'));
  };
  const fail = (err) => {
    if (err instanceof SftpgoError && err.code === 'cancelled') return;
    connection.report(err);
    api.toast.error(errorText(t, err));
  };
  const run = async (kind, fn) => {
    setBusy(kind);
    try { await fn(); } catch (err) { fail(err); } finally { setBusy(null); }
  };
  const reload = () => { setReloadKey((k) => k + 1); onChanged?.(); };
  useEffect(() => { if (uploadRef) uploadRef.current = () => void openUpload(); });

  // Upload opens a dialog: Bulwark's file-drop overlay covers the page during a drag
  // and steps aside only for dialogs, so drops work there (upload-dialog.js).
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
  const edit = (entry) => void openRoute(api, editPath(entry.path));
  const view = (entry) => void openRoute(api, viewPath(entry.path));

  // PDF tools (Stirling-PDF), when the admin set up the PDF service.
  const pdf = useMemo(() => createPdfClient(api, pdfUrl), [pdfUrl]);
  const pdfTools = (entry) => run('pdf', async () => {
    const result = await api.ui.openDialog({
      title: t('pdf.title', { name: entry.name }), slot: 'plugin-dialog', width: 560,
      extraProps: { view: 'pdf', path: entry.path, name: entry.name, size: entry.size, pdfUrl },
    });
    if (result?.path) { api.toast.success(t(`pdf.done.${result.tool}`)); onChanged?.(); await go(result.path); reload(); }
  });
  // Image tools (F16): in the browser; the dialog saves the result.
  const imageTools = (entry) => run('image', async () => {
    const result = await api.ui.openDialog({
      title: t('img.title', { name: entry.name }), slot: 'plugin-dialog', width: 520,
      extraProps: { view: 'image', path: entry.path, name: entry.name, size: entry.size },
    });
    if (result?.path) { api.toast.success(t('img.done', { name: baseName(result.path), change: sizeChange(result, api.i18n.getLocale?.()) })); onChanged?.(); await go(result.path); reload(); }
  });
  const convert = (entry) => run('convert', async () => {
    const req = convertRequest(entry.name);
    const bytes = await client.download(entry);
    const out = await pdf.run(req.endpoint, [{ bytes, name: entry.name, type: 'application/octet-stream' }], req.fields);
    const dest = await planUpload(client, parentPath(entry.path), resultName(entry.name));
    await client.upload(dest, out.bytes);
    api.toast.success(t('pdf.converted', { name: baseName(dest) }));
    onChanged?.(); await go(dest); reload();
  });

  // Zip (F12): SFTPGo builds the zip; it lands next to what was zipped.
  const compress = (entry) => run('zip', async () => {
    const bytes = await client.zip([entry.path]);
    const dest = await planUpload(client, parentPath(entry.path), zipName(entry.name));
    await client.upload(dest, bytes);
    api.toast.success(t('zip.made', { name: baseName(dest) }));
    onChanged?.(); await go(dest); reload();
  });
  // Unzip (F12): read it here, write every file into a new folder next to it.
  const extract = (entry) => run('unzip', async () => {
    const zip = readZip(await client.download(entry));
    const into = await planUpload(client, parentPath(entry.path), extractFolderName(entry.name));
    await client.mkdir(into);
    for (const f of zip.folders) await client.mkdir(joinRelative(into, f));
    let done = 0;
    for (const f of zip.files) {
      await client.upload(joinRelative(into, f.path), await f.read());
      done += 1;
    }
    api.toast.success(t('zip.extracted', { count: done, name: baseName(into) }));
    onChanged?.(); await go(into); reload();
  });

  const share = (entry) => run('share', async () => {
    const result = await api.ui.openDialog({
      title: t('share.title', { name: entry.name || t('browser.home') }), slot: 'plugin-dialog', width: 520,
      extraProps: { view: 'share', path: entry.path, name: entry.name, isDir: !!entry.isDir },
    });
    if (result?.id) { api.toast.success(t('share.made')); onChanged?.(); }
  });

  // Beside the pane, clicking the open file again keeps it, as in Mail.
  const select = (entry) => { if (paneFile?.path !== entry.path) void go(file?.path === entry.path ? folder : entry.path); };
  // The pane's ×, also when the address already moved on (the browser's Back button).
  const closePane = async () => {
    if (!(await mayLeave())) return;
    kept.current = null; redraw((n) => n + 1);
    await go(folder);
  };
  // Projects (F17): "Create project" on a folder that isn't in one, else its project.
  const project = useFolderProject(api, place.resolving ? null : folder, reloadKey + (appKey || 0) * 1000);
  const tight = useNarrow(TIGHT);

  // One "New" button for everything that can be created here.
  const newMenu = (trigger) => h(NewMenu, {
    label: t('new.button'), trigger,
    items: [
      { id: 'folder', icon: 'folder-plus', color: 'color-mix(in srgb, var(--color-warning) 80%, transparent)', label: t('new.folder'), onSelect: () => void newFolder() },
      { id: 'document', icon: 'file-text', color: 'color-mix(in srgb, var(--color-chart-1) 80%, transparent)', label: t('new.document'), onSelect: () => void newDocument() },
      { id: 'sheet', icon: 'table', color: 'color-mix(in srgb, var(--color-chart-2) 80%, transparent)', label: t('new.sheet'), onSelect: () => void newSheet() },
      { id: 'markdown', icon: 'markdown', color: 'color-mix(in srgb, var(--color-chart-3) 80%, transparent)', label: t('new.markdown'), onSelect: () => void newMarkdown() },
      { id: 'whiteboard', icon: 'brush', color: 'color-mix(in srgb, var(--color-chart-5) 80%, transparent)', label: t('new.whiteboard'), onSelect: () => void newDrawing() },
    ],
  });

  // The folder's own actions; beside the pane, deleting it is in the menu too.
  const folderItems = (withDelete) => [
    { id: 'share', icon: 'share', label: t('files.shareFolder'), onSelect: () => void share({ path: folder, name: baseName(folder), isDir: true }) },
    { id: 'zip', icon: 'archive', label: t('zip.compressFolder'), onSelect: () => void compress({ path: folder, name: baseName(folder), isDir: true }) },
    // The open file moves with its folder: unsaved changes first.
    { id: 'rename', icon: 'pencil', label: t('files.renameFolder'), onSelect: () => { if (!unsaved()) void renameFolder(); } },
    ...(withDelete ? [{ id: 'delete', icon: 'trash', label: t('files.deleteFolder'), danger: true, separated: true, onSelect: () => { if (!unsaved()) void deleteFolder(); } }] : []),
  ];

  // Rename or delete the folder being shown, from its own page.
  const here = { path: folder, name: baseName(folder), isDir: true };
  const renameFolder = () => run('folder-menu', async () => { const to = await renameEntry(api, client, here); if (to) { onChanged?.(); await go(to); } });
  const deleteFolder = () => run('folder-menu', async () => {
    if (await deleteEntry(api, client, here)) { api.toast.success(t('files.deleted', { name: here.name })); onChanged?.(); await go(parentPath(folder)); }
  });

  // What can be done with the selected file: in the list's bar, or on top of the pane.
  const unsaved = () => { if (!hasUnsaved()) return false; api.toast.error(t('pane.saveFirst')); return true; };
  const fileActions = (small) => (!file ? null : [
    pdf.available && isPdf(file) ? h(ToolbarButton, { key: 'pdf', icon: 'file-type-pdf', label: t('pdf.tools'), compact: small, busy: busy === 'pdf', disabled: !!busy, onClick: () => void pdfTools(file) }) : null,
    isToolImage(file) ? h(ToolbarButton, { key: 'image', icon: 'photo-edit', label: t('img.tools'), compact: small, busy: busy === 'image', disabled: !!busy, onClick: () => void imageTools(file) }) : null,
    isZip(file) ? h(ToolbarButton, { key: 'unzip', icon: 'archive', label: t('zip.extract'), compact: small, busy: busy === 'unzip', disabled: !!busy, onClick: () => void extract(file) }) : null,
    canDownload(file) ? h(ToolbarButton, { key: 'download', icon: 'download', label: t('files.download'), compact: true, busy: busy === 'download', disabled: !!busy, onClick: () => void run('download', () => downloadToComputer(api, client, file)) }) : null,
    h(NewMenu, {
      key: 'more',
      label: t('files.fileActions'),
      trigger: (m) => h(ToolbarButton, { icon: 'dots', label: t('files.fileActions'), compact: true, busy: ['zip', 'share', 'rename', 'attach', 'convert', 'delete'].includes(busy), disabled: !!busy, onClick: m.toggle }),
      items: [
        ...(attachable(file) ? [{ id: 'attach', icon: 'paperclip', label: t('files.attachNew'), onSelect: () => void run('attach', () => attachToNewMessage(api, client, file)) }] : []),
        ...(pdf.available && canConvert(file) ? [{ id: 'convert', icon: 'file-type-pdf', label: t('pdf.convert'), onSelect: () => void convert(file) }] : []),
        { id: 'share', icon: 'share', label: t('files.share'), onSelect: () => void share(file) },
        ...(isZip(file) ? [] : [{ id: 'zip', icon: 'archive', label: t('zip.compress'), onSelect: () => void compress(file) }]),
        { id: 'rename', icon: 'pencil', label: t('files.rename'), onSelect: () => { if (!unsaved()) void run('rename', async () => { const to = await renameEntry(api, client, file); if (to) await go(to); }); } },
        { id: 'delete', icon: 'trash', label: t('files.delete'), danger: true, separated: true, onSelect: () => { if (!unsaved()) void run('delete', async () => { if (await deleteEntry(api, client, file)) { api.toast.success(t('files.deleted', { name: file.name })); await go(folder); reload(); } }); } },
      ],
    }),
  ]);

  let toolbar;
  if (file && !paneFile) {
    toolbar = h(Toolbar, null,
      lead,
      h(ToolbarButton, { icon: 'x', label: t('files.clearSelection'), compact: true, onClick: () => void go(folder) }),
      narrow ? null : h(Text, { weight: 'medium', truncate: true }, file.name),
      h(ToolbarSpacer, null),
      canPreview(file) ? h(ToolbarButton, { icon: 'eye', label: t('view.open'), compact: narrow, onClick: () => view(file) }) : null,
      isEditable(file) ? h(ToolbarButton, { icon: 'file-pencil', label: t('editor.edit'), compact: narrow, onClick: () => edit(file) }) : null,
      fileActions(narrow));
  } else if (slim && filterOpen) {
    // Phones, and beside the pane: the filter takes the whole bar while it's open.
    toolbar = h(Toolbar, null,
      lead,
      browserBar({ api, browser, path: folder, onNavigate: (p) => void go(p) })[1],
      h(ToolbarButton, { icon: 'x', label: t('common.close'), compact: true, onClick: () => { browser.setFilter(''); setFilterOpen(false); } }));
  } else if (paneFile) {
    const link = projectAction({ api, project });
    toolbar = h(Toolbar, null,
      browserBar({ api, browser, path: folder, onNavigate: (p) => void go(p) })[0],
      h(ToolbarSpacer, null),
      h(ToolbarButton, { key: 'filter', icon: 'search', label: t('browser.filter'), compact: true, onClick: () => setFilterOpen(true) }),
      newMenu((m) => h(ToolbarButton, { icon: 'plus', label: t('new.button'), compact: true, busy: ['document', 'sheet', 'drawing', 'folder'].includes(busy), onClick: m.toggle })),
      h(NewMenu, {
        label: t('files.folderActions'),
        trigger: (m) => h(ToolbarButton, { icon: 'dots', label: t('files.folderActions'), compact: true, busy: ['upload', 'zip', 'share', 'folder-menu'].includes(busy), disabled: !!busy, onClick: m.toggle }),
        items: [
          { id: 'upload', icon: 'upload', label: t('files.upload'), onSelect: () => void openUpload() },
          ...(link ? [{ id: 'project', icon: 'layout-kanban', label: link.label, onSelect: link.open }] : []),
          ...(folder !== '/' ? folderItems(true) : []),
        ],
      }));
  } else {
    const [crumbs, filter] = browserBar({ api, browser, path: folder, onNavigate: (p) => void go(p) });
    toolbar = h(Toolbar, null,
      lead,
      crumbs,
      h(ToolbarSpacer, null),
      slim ? h(ToolbarButton, { key: 'filter', icon: 'search', label: t('browser.filter'), compact: true, onClick: () => setFilterOpen(true) }) : filter,
      projectButton({ api, project, compact: slim || tight }),
      h(ToolbarButton, { icon: 'upload', label: t('files.upload'), compact: slim, onClick: () => void openUpload() }),
      newMenu((m) => h(ToolbarButton, { icon: 'plus', label: t('new.button'), compact: slim, busy: ['document', 'sheet', 'drawing', 'folder'].includes(busy), onClick: m.toggle })),
      folder !== '/' ? h(NewMenu, {
        label: t('files.folderActions'),
        trigger: (m) => h(ToolbarButton, { icon: 'dots', label: t('files.folderActions'), compact: true, busy: ['zip', 'share', 'folder-menu'].includes(busy), disabled: !!busy, onClick: m.toggle }),
        items: folderItems(false),
      }) : null,
      folder !== '/' ? h(ToolbarButton, { icon: 'trash', label: t('files.deleteFolder'), compact: true, disabled: !!busy, onClick: () => void deleteFolder() }) : null)

  }

  const empty = h(EmptyState, {
    icon: 'upload', title: t('browser.empty'), description: t('files.uploadHint'),
    actions: [
      h(Button, { key: 'upload', size: 'sm', icon: 'upload', onClick: () => void openUpload() }, t('files.upload')),
      h('span', { key: 'new' }, newMenu((m) => h(Button, { size: 'sm', variant: 'secondary', icon: 'plus', onClick: m.toggle }, t('new.button')))),
    ],
  });

  const list = h(Page, { flush: true },
    toolbar,
    place.resolving && !browser.entries.length ? h(Loading, { label: t('browser.loading') }) : h(BrowserList, {
      api, browser, mode: 'manage', selected, columns: !paneFile, compact: !!paneFile, empty, onMove,
      isDisabled: () => false,
      onNavigate: (p) => void go(p),
      onToggle: select,
    }));

  // The same elements with and without the pane, so opening it keeps the list as it was.
  return h('div', { ref: roomRef, style: { display: 'flex', height: '100%', minHeight: 0 } },
    h('div', { key: 'list', 'data-testid': 'drive-list', style: paneFile ? { flex: 'none', width: listWidth, minWidth: 0, height: '100%', overflow: 'auto' } : { flex: 1, minWidth: 0, height: '100%' } }, list),
    paneFile ? h(Divider, { key: 'divider', label: t('pane.resize'), width: listWidth, onResize: setListWidth, onDragging: setDragging }) : null,
    paneFile ? h('div', { key: 'pane', style: { flex: 1, minWidth: 0, minHeight: 0, display: 'flex', pointerEvents: dragging ? 'none' : undefined } },
      h(FilePane, { api, client, connection, file: paneFile, action: paneAction(paneFile), config, actions: fileActions(true), onChanged: reload, onClose: () => void closePane() })) : null);
}
