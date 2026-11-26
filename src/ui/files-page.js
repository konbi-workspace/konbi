// F6: the SFTPGo page (api.ui.setPages, slot "app-page"). Every place has its
// own URL: /apps/sftpgo/files/<folder>, or /<folder>/<file> to open a folder
// with that file selected. Moving around goes through api.ui.openPage, so
// Back, Forward, reload and bookmarks work. Upload (button or drop), new
// folder, refresh; on a file: download, attach to a new message, rename,
// delete, open in SFTPGo. Layout after Bulwark's Nextcloud plugin (AGPL-3.0).

import { createElement as h, useEffect, useMemo, useRef, useState } from 'react';
import {
  Alert, Button, EmptyState, ListRow, Loading, Page, ProgressBar, RowAction, Stack, Text, Toolbar, ToolbarButton, ToolbarSpacer,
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
import { SHARES_PAGE_ID, SharesView } from './shares-page.js';

export const PAGE_ID = 'files';
const NARROW = '(max-width: 640px)';

/** The page path (no leading slash, as the host passes it) for an SFTPGo path. */
export function pagePath(path) {
  const p = normalizePath(path);
  return p === '/' ? '' : p.slice(1);
}

function useNarrow() {
  const query = typeof window !== 'undefined' && typeof window.matchMedia === 'function' ? window.matchMedia(NARROW) : null;
  const [narrow, setNarrow] = useState(() => query?.matches ?? false);
  useEffect(() => {
    if (!query) return undefined;
    const on = () => setNarrow(query.matches);
    query.addEventListener?.('change', on);
    return () => query.removeEventListener?.('change', on);
  }, []);
  return narrow;
}

export function FilesPage({ pageId = PAGE_ID, path = '' }) {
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
  if (pageId === SHARES_PAGE_ID) return h(SharesView, { api, client, connection, selectedId: String(path ?? '').split('/')[0] || null });
  return h(FilesBrowser, { api, client, connection, target: normalizePath('/' + String(path ?? '')) });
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

function UploadRow({ api, job, onCancel, onDismiss, onRetry }) {
  const t = api.i18n.t;
  const locale = api.i18n.getLocale?.();
  const subtitle = job.state === 'running'
    ? h(Stack, { gap: 1 },
      t('files.uploading', { loaded: formatSize(job.loaded, locale), total: formatSize(job.total, locale) }),
      h(ProgressBar, { value: job.total ? job.loaded / job.total : null, label: job.file.name }))
    : job.state === 'queued' ? t('files.queued')
      : job.state === 'done' ? t('files.uploaded')
        : job.state === 'cancelled' ? t('files.uploadCancelled') : errorText(t, job.error);
  const actions = job.state === 'running' || job.state === 'queued'
    ? h(RowAction, { icon: 'x', label: t('common.cancel'), onClick: () => onCancel(job) })
    : [
      job.state === 'error' || job.state === 'cancelled' ? h(RowAction, { key: 'retry', icon: 'refresh', label: t('common.retry'), onClick: () => onRetry(job) }) : null,
      h(RowAction, { key: 'dismiss', icon: 'x', label: t('files.dismiss'), onClick: () => onDismiss(job) }),
    ];
  return h(ListRow, { title: job.file.name, icon: job.file.name, subtitle, actions });
}

function FilesBrowser({ api, client, connection, target }) {
  const t = api.i18n.t;
  const narrow = useNarrow();
  const place = usePlace(client, target);
  const folder = place.folder;
  const [reloadKey, setReloadKey] = useState(0);
  const [jobs, setJobs] = useState([]);
  const [busy, setBusy] = useState(null);
  const [dragging, setDragging] = useState(false);
  const [filterOpen, setFilterOpen] = useState(false);
  const inputRef = useRef(null);
  const controllers = useRef(new Map());
  const queue = useRef(Promise.resolve());
  const browser = useBrowser({ api, client, path: folder, reloadKey, onError: connection.report });

  const selected = useMemo(() => {
    const hit = place.select && browser.entries.find((e) => e.path === place.select);
    return hit ? new Map([[hit.path, hit]]) : new Map();
  }, [place.select, browser.entries]);
  const file = [...selected.values()][0] ?? null;

  /** Move the tab: the host updates the URL and hands us the new path. */
  const go = async (path) => {
    let ok = false;
    try { ok = await api.ui.openPage(PAGE_ID, pagePath(path)); } catch { ok = false; }
    if (ok === false) api.toast.error(t('files.cantNavigate'));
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
  const reload = () => setReloadKey((k) => k + 1);

  // Uploads: one at a time (the proxy may refuse parallel ones).
  const update = (id, patch) => setJobs((list) => list.map((j) => (j.id === id ? { ...j, ...patch } : j)));
  const runJob = async (job) => {
    if (!controllers.current.has(job.id)) return; // cancelled while queued
    const controller = controllers.current.get(job.id);
    update(job.id, { state: 'running', loaded: 0, error: null });
    try {
      if (job.file.size > UPLOAD_LIMIT) throw new SftpgoError('too_large_upload', { detail: job.file.name });
      const dest = await planUpload(client, job.folder, cleanName(job.file.name));
      await client.upload(dest, job.file, { signal: controller.signal, onProgress: (loaded, total) => update(job.id, { loaded, total: total || job.file.size }) });
      update(job.id, { state: 'done', loaded: job.file.size });
      reload();
      // The file is in the list now; the finished row goes after a moment.
      setTimeout(() => setJobs((list) => list.filter((j) => j.id !== job.id || j.state !== 'done')), 3000);
    } catch (err) {
      if (controller.signal.aborted || (err instanceof SftpgoError && err.code === 'cancelled')) update(job.id, { state: 'cancelled' });
      else { connection.report(err); update(job.id, { state: 'error', error: err }); }
    } finally {
      controllers.current.delete(job.id);
    }
  };
  const enqueue = (job) => {
    controllers.current.set(job.id, new AbortController());
    update(job.id, { state: 'queued' });
    queue.current = queue.current.catch(() => {}).then(() => runJob(job));
  };
  const addFiles = (files) => {
    const added = [...files].map((file) => ({ id: `${Date.now()}-${Math.random()}`, file, folder, state: 'queued', loaded: 0, total: file.size }));
    setJobs((list) => [...list.filter((j) => j.state !== 'done'), ...added]);
    for (const job of added) { controllers.current.set(job.id, new AbortController()); queue.current = queue.current.catch(() => {}).then(() => runJob(job)); }
  };

  const newFolder = () => run('folder', async () => {
    const answer = await api.ui.prompt({
      title: t('save.newFolder'), confirmLabel: t('save.create'), cancelLabel: t('common.cancel'),
      fields: [{ name: 'name', label: t('save.folderName'), placeholder: t('save.folderName'), required: true }],
    });
    const raw = String(answer?.name ?? '').trim();
    if (!raw) return;
    await go(await client.mkdir(joinPath(folder, cleanName(raw))));
  });

  const share = (entry) => run('share', async () => {
    const result = await api.ui.openDialog({
      title: t('share.title', { name: entry.name || t('browser.home') }), slot: 'plugin-dialog', width: 520,
      extraProps: { view: 'share', path: entry.path, name: entry.name, isDir: !!entry.isDir },
    });
    if (result?.id) api.toast.success(t('share.made'));
  });

  const select = (entry) => void go(file?.path === entry.path ? folder : entry.path);

  let toolbar;
  if (file) {
    toolbar = h(Toolbar, null,
      h(ToolbarButton, { icon: 'x', label: t('files.clearSelection'), compact: true, onClick: () => void go(folder) }),
      narrow ? null : h(Text, { weight: 'medium', truncate: true }, file.name),
      h(ToolbarSpacer, null),
      canDownload(file) ? h(ToolbarButton, { icon: 'download', label: t('files.download'), compact: true, busy: busy === 'download', disabled: !!busy, onClick: () => void run('download', () => downloadToComputer(api, client, file)) }) : null,
      attachable(file) ? h(ToolbarButton, { icon: 'paperclip', label: t('files.attachNew'), compact: narrow, busy: busy === 'attach', disabled: !!busy, onClick: () => void run('attach', () => attachToNewMessage(api, client, file)) }) : null,
      h(ToolbarButton, { icon: 'share', label: t('files.share'), compact: narrow, disabled: !!busy, onClick: () => void share(file) }),
      h(ToolbarButton, { icon: 'pencil', label: t('files.rename'), compact: true, disabled: !!busy, onClick: () => void run('rename', async () => { const to = await renameEntry(api, client, file); if (to) await go(to); }) }),
      h(ToolbarButton, { icon: 'trash', label: t('files.delete'), compact: true, disabled: !!busy, onClick: () => void run('delete', async () => { if (await deleteEntry(api, client, file)) { api.toast.success(t('files.deleted', { name: file.name })); await go(folder); reload(); } }) }),
      h(ToolbarButton, { icon: 'external-link', label: t('files.open'), compact: true, onClick: () => void Promise.resolve().then(() => api.ui.openExternalUrl(client.webUrl(folder))).catch(() => {}) }));
  } else if (narrow && filterOpen) {
    // Phones: the filter takes the whole bar while it's open.
    toolbar = h(Toolbar, null,
      browserBar({ api, browser, path: folder, onNavigate: (p) => void go(p) })[1],
      h(ToolbarButton, { icon: 'x', label: t('common.close'), compact: true, onClick: () => { browser.setFilter(''); setFilterOpen(false); } }));
  } else {
    const [crumbs, filter] = browserBar({ api, browser, path: folder, onNavigate: (p) => void go(p) });
    toolbar = h(Toolbar, null,
      crumbs,
      narrow ? h(ToolbarButton, { key: 'filter', icon: 'search', label: t('browser.filter'), compact: true, onClick: () => setFilterOpen(true) }) : filter,
      h(ToolbarSpacer, null),
      h(ToolbarButton, { icon: 'upload', label: t('files.upload'), compact: narrow, onClick: () => inputRef.current?.click() }),
      h(ToolbarButton, { icon: 'folder-plus', label: t('save.newFolder'), compact: true, busy: busy === 'folder', onClick: () => void newFolder() }),
      folder !== '/' ? h(ToolbarButton, { icon: 'share', label: t('files.shareFolder'), compact: true, disabled: !!busy, onClick: () => void share({ path: folder, name: baseName(folder), isDir: true }) }) : null,
      narrow ? null : h(ToolbarButton, { icon: 'link', label: t('shares.title'), compact: true, onClick: () => void Promise.resolve(api.ui.openPage(SHARES_PAGE_ID, '')).catch(() => {}) }),
      folder !== '/' ? h(ToolbarButton, { icon: 'pencil', label: t('files.renameFolder'), compact: true, disabled: !!busy, onClick: () => void renameFolder() }) : null,
      folder !== '/' ? h(ToolbarButton, { icon: 'trash', label: t('files.deleteFolder'), compact: true, disabled: !!busy, onClick: () => void deleteFolder() }) : null,
      narrow ? null : h(ToolbarButton, { icon: 'refresh', label: t('files.refresh'), compact: true, busy: browser.loading, onClick: reload }));
  }

  // Rename or delete the folder being shown, from its own page.
  const here = { path: folder, name: baseName(folder), isDir: true };
  const renameFolder = () => run('folder-menu', async () => { const to = await renameEntry(api, client, here); if (to) await go(to); });
  const deleteFolder = () => run('folder-menu', async () => {
    if (await deleteEntry(api, client, here)) { api.toast.success(t('files.deleted', { name: here.name })); await go(parentPath(folder)); }
  });

  const uploads = jobs.map((job) => h(UploadRow, {
    key: job.id, api, job,
    onCancel: (j) => { const c = controllers.current.get(j.id); if (c) { c.abort(); if (j.state === 'queued') { controllers.current.delete(j.id); update(j.id, { state: 'cancelled' }); } } },
    onRetry: (j) => enqueue(j),
    onDismiss: (j) => setJobs((list) => list.filter((x) => x.id !== j.id)),
  }));

  const empty = h(EmptyState, {
    icon: 'upload', title: t('browser.empty'), description: t('files.uploadHint'),
    actions: [
      h(Button, { key: 'upload', size: 'sm', icon: 'upload', onClick: () => inputRef.current?.click() }, t('files.upload')),
      h(Button, { key: 'folder', size: 'sm', variant: 'secondary', icon: 'folder-plus', onClick: () => void newFolder() }, t('save.newFolder')),
    ],
  });

  return h('div', {
    style: { height: '100%' },
    onDragOver: (e) => { if (e.dataTransfer?.types?.includes('Files')) { e.preventDefault(); setDragging(true); } },
    onDragLeave: () => setDragging(false),
    onDrop: (e) => { e.preventDefault(); setDragging(false); if (e.dataTransfer?.files?.length) addFiles(e.dataTransfer.files); },
  },
  h(Page, { flush: true },
    h('input', {
      ref: inputRef, type: 'file', multiple: true, hidden: true, 'aria-hidden': 'true', tabIndex: -1, 'data-testid': 'sftpgo-upload-input',
      onChange: (e) => { if (e.target.files?.length) addFiles(e.target.files); e.target.value = ''; },
    }),
    toolbar,
    dragging ? h(Alert, { tone: 'info', icon: 'upload' }, t('files.dropHere')) : null,
    place.resolving && !browser.entries.length ? h(Loading, { label: t('browser.loading') }) : h(BrowserList, {
      api, browser, mode: 'manage', selected, columns: true, empty,
      before: uploads.length ? uploads : null,
      isDisabled: () => false,
      onNavigate: (p) => void go(p),
      onToggle: select,
    })));
}
