// What can be done with a file (or zipped and shared folder), wherever it is open: the
// list's bar, the reading pane, the full view. Moved here from files-page.js.

import * as music from '../lib/player.js';
import { previewKind } from '../lib/preview.js';
import { createElement as h, useState, useEffect } from 'react';
import { ToolbarButton } from '@plugin-host/ui';
import { SftpgoError, errorText } from '../lib/errors.js';
import { attachable } from '../lib/attach.js';
import { attachToNewMessage, canDownload, deleteEntry, downloadToComputer, renameEntry } from '../lib/files.js';
import { canTurnInEditor, isToolImage } from '../lib/images.js';
import { hasUnsaved } from '../lib/leave.js';
import { baseName, parentPath } from '../lib/paths.js';
import { planUpload } from '../lib/save.js';
import { copyInto, moveInto } from '../lib/transfer.js';
import { chooseFolder } from './selection.js';
import { isPdf } from '../lib/shrink.js';
import { extractFolderName, isZip, joinRelative, readZip, zipName } from '../lib/zip.js';
import { sizeChange } from './image-dialog.js';
import { ImageMenu } from './image-menu.js';
import { canEditPhoto } from '../../shared/photo-editor/src/photo.js';
import { NewMenu } from './new-menu.js';
import { TagsMenu } from './tags-menu.js';

/** The "Tags…" dialog for one or several files and folders. */
export function openTags(api, entries) {
  const items = entries.map((e) => ({ path: e.path, name: e.name }));
  const name = items.length === 1 ? items[0].name : api.i18n.t('select.count', { count: items.length });
  return api.ui.openDialog({ title: api.i18n.t('labels.dialog', { name }), slot: 'plugin-dialog', width: 440, extraProps: { view: 'tags', items } });
}

/**
 * `open(path)` shows a file or folder that was just made or renamed; `gone(folder)` leaves
 * a deleted file; `changed()` lists again. Without a client (not connected) nothing runs.
 */
export function useFileActions({ api, client, connection, open, gone, changed, canTag = () => false, allTags = null }) {
  // The status entry follows the player.
  const [, played] = useState(0);
  useEffect(() => music.subscribe(() => played((n) => n + 1)), []);
  const t = api.i18n.t;
  const [busy, setBusy] = useState(null);
  const [shared, setShared] = useState(0);              // links made here, so they show
  const fail = (err) => {
    if (err instanceof SftpgoError && err.code === 'cancelled') return;
    connection.report(err);
    api.toast.error(errorText(t, err));
  };
  const run = async (kind, fn) => {
    setBusy(kind);
    try { await fn(); } catch (err) { fail(err); } finally { setBusy(null); }
  };
  const unsaved = () => { if (!hasUnsaved()) return false; api.toast.error(t('pane.saveFirst')); return true; };

  // Image tools (F16): in the browser; the dialog saves the result.
  const imageTools = (entry, tool) => run('image', async () => {
    const result = await api.ui.openDialog({
      title: t('img.title', { tool: t(`img.tool.${tool}`), name: entry.name }), slot: 'plugin-dialog', width: 520,
      extraProps: { view: 'image', path: entry.path, name: entry.name, size: entry.size, tool },
    });
    if (result?.path) { api.toast.success(t('img.done', { name: baseName(result.path), change: sizeChange(result, api.i18n.getLocale?.()) })); await open(result.path); changed(); }
  });
  // A smaller copy of a PDF (F22): made on the server, beside the file.
  const shrink = (entry) => run('shrink', async () => {
    const result = await api.ui.openDialog({
      title: t('pdf.title', { name: entry.name }), slot: 'plugin-dialog', width: 520,
      extraProps: { view: 'shrink', path: entry.path, name: entry.name },
    });
    if (result?.path) { api.toast.success(t('pdf.done', { name: baseName(result.path), change: sizeChange(result, api.i18n.getLocale?.()) })); await open(result.path); }
    changed();                                           // closed while it ran: the copy may be there
  });
  // Some pages of a PDF into a new file beside it (F49): chosen in a dialog, on thumbnails.
  // `mode`: 'extract' (F49) or 'rotate' (F50).
  const pagesDialog = (entry, drawUrl, mode) => run('pages', async () => {
    const result = await api.ui.openDialog({
      title: t(mode === 'rotate' ? 'rotate.title' : 'pages.title', { name: entry.name }), slot: 'plugin-dialog', width: 720,
      extraProps: { view: 'pages', mode, path: entry.path, size: entry.size, drawUrl },
    });
    if (!result?.path) return;
    client.forget();
    api.toast.success(t(mode === 'rotate' ? 'rotate.done' : 'pages.done', { name: baseName(result.path) }));
    await open(result.path); changed();
  });
  const extractPdf = (entry, drawUrl = '') => pagesDialog(entry, drawUrl, 'extract');
  const rotatePdf = (entry, drawUrl = '') => pagesDialog(entry, drawUrl, 'rotate');
  // Zip (F12): SFTPGo builds the zip; it lands next to what was zipped.
  const compress = (entry) => run('zip', async () => {
    const bytes = await client.zip([entry.path]);
    const dest = await planUpload(client, parentPath(entry.path), zipName(entry.name));
    await client.upload(dest, bytes);
    api.toast.success(t('zip.made', { name: baseName(dest) }));
    await open(dest); changed();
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
    await open(into, true); changed();
  });
  const share = (entry) => run('share', async () => {
    const result = await api.ui.openDialog({
      title: t('share.title', { name: entry.name || t('browser.home') }), slot: 'plugin-dialog', width: 520,
      extraProps: { view: 'share', path: entry.path, name: entry.name, isDir: !!entry.isDir },
    });
    if (result?.id) { api.toast.success(t('share.made')); setShared((n) => n + 1); changed(); }
  });
  // Share a folder with people and groups (F34); `id` when it was given to me and I may share it on.
  const people = (entry, id = null) => run('people', async () => {
    const result = await api.ui.openDialog({
      title: t('people.title', { name: entry.name }), slot: 'plugin-dialog', width: 560,
      extraProps: { view: 'people', path: entry.path, name: entry.name, id },
    });
    if (result?.changed) changed();
  });
  // Tags (F42): the dialog ticks and creates; Drive lists again when it closes.
  const tags = (entry) => run('tags', async () => {
    await openTags(api, [entry]);
    changed();                                           // closed by Esc too: something may be ticked
  });
  // Copies and moves (F26): never over another file.
  const duplicate = (entry) => run('copy', async () => { const to = await copyInto(client, entry, parentPath(entry.path)); api.toast.success(t('select.duplicated', { count: 1 })); await open(to); changed(); });
  const copyTo = (entry) => run('copy', async () => {
    const folder = await chooseFolder(api, 'copy', [entry], parentPath(entry.path));
    if (folder === null) return;
    await copyInto(client, entry, folder);
    api.toast.success(t('select.copied', { count: 1, folder: folder === '/' ? t('browser.home') : baseName(folder) })); changed();
  });
  const move = (entry) => { if (!unsaved()) void run('move', async () => {
    const folder = await chooseFolder(api, 'move', [entry], parentPath(entry.path));
    if (folder === null) return;
    const to = await moveInto(api, client, entry, folder);
    if (to) { api.toast.success(t('move.done', { name: baseName(to), folder: folder === '/' ? t('browser.home') : baseName(folder) })); await open(to); changed(); }
  }); };
  const download = (entry) => run('download', () => downloadToComputer(api, client, entry));
  const attach = (entry) => run('attach', () => attachToNewMessage(api, client, entry));
  const rename = (entry) => { if (!unsaved()) void run('rename', async () => { const to = await renameEntry(api, client, entry); if (to) { await open(to); changed(); } }); };
  const remove = (entry) => { if (!unsaved()) void run('delete', async () => { if (await deleteEntry(api, client, entry)) { api.toast.success(t('files.deleted', { name: entry.name })); await gone(parentPath(entry.path)); changed(); } }); };

  /** The entries of a file's ⋮; a song's can put it in the status. */
  const menuItems = (file, tight = true) => [
        ...(previewKind(file.name) === 'audio' && music.playerState().offered ? [{ id: 'status', icon: music.playerState().share ? 'check' : 'mood-smile', label: t('share.song'), onSelect: () => music.setShare(!music.playerState().share) }] : []),
        ...(canDownload(file) && tight ? [{ id: 'download', icon: 'download', label: t('files.download'), onSelect: () => void download(file) }] : []),
        ...(attachable(file) ? [{ id: 'attach', icon: 'paperclip', label: t('files.attachNew'), onSelect: () => void attach(file) }] : []),
        { id: 'share', icon: 'share', label: t('files.share'), onSelect: () => void share(file) },
        { id: 'duplicate', icon: 'files', label: t('select.duplicate'), onSelect: () => void duplicate(file) },
        { id: 'copy', icon: 'copy', label: t('select.copy'), onSelect: () => void copyTo(file) },
        { id: 'move', icon: 'folder-symlink', label: t('select.move'), onSelect: () => move(file) },
        ...(isZip(file) ? [] : [{ id: 'zip', icon: 'archive', label: t('zip.compress'), onSelect: () => void compress(file) }]),
        { id: 'rename', icon: 'pencil', label: t('files.rename'), onSelect: () => rename(file) },
        { id: 'delete', icon: 'trash', label: t('files.delete'), danger: true, separated: true, onSelect: () => remove(file) },
  ];

  /** The toolbar buttons of a file; `small` leaves out labels, `tight` puts Download in the menu.
   *  `retouch`: given where no viewer shows the file (an open picture has its Image button in the viewer). */
  const buttons = (file, small, tight = false, retouch = null) => (!file ? null : [
    retouch && isToolImage(file) ? h(ImageMenu, { key: 'image', api, compact: small, busy: busy === 'image', disabled: !!busy,
      retouch: canEditPhoto(file.name), onEdit: canTurnInEditor(file) ? (tool) => retouch(file, tool) : null, onTool: (tool) => { if (!unsaved()) void imageTools(file, tool); } }) : null,
    isZip(file) ? h(ToolbarButton, { key: 'unzip', icon: 'archive', label: t('zip.extract'), compact: small, busy: busy === 'unzip', disabled: !!busy, onClick: () => void extract(file) }) : null,
    canDownload(file) && !tight ? h(ToolbarButton, { key: 'download', icon: 'download', label: t('files.download'), compact: true, busy: busy === 'download', disabled: !!busy, onClick: () => void download(file) }) : null,
    allTags?.available && canTag(file) ? h(TagsMenu, { key: 'tags', api, all: allTags, items: [{ path: file.path, name: file.name }], changed, onNew: () => tags(file), compact: small, disabled: !!busy }) : null,
    h(NewMenu, {
      key: 'more',
      label: t('files.fileActions'),
      trigger: (m) => h(ToolbarButton, { icon: 'dots', label: t('files.fileActions'), compact: true, busy: ['zip', 'share', 'rename', 'attach', 'delete', 'copy', 'move'].includes(busy), disabled: !!busy, onClick: m.toggle }),
      items: menuItems(file, tight),
    }),
  ]);
  return { busy, shared, run, unsaved, imageTools, compress, shrink, extractPdf, rotatePdf, share, people, tags, download, attach, buttons, menuItems };
}
