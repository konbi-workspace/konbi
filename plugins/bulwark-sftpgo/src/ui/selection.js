// Several items at once (SPEC F25): the ticked rows of the file list, the bar that takes the
// list's place of buttons while some are ticked, and what it does with them.

import { createElement as h, useEffect, useMemo, useState } from 'react';
import { Text, Toolbar, ToolbarButton, ToolbarSpacer } from '@plugin-host/ui';
import { DOWNLOAD_LIMIT, UPLOAD_LIMIT } from '../lib/client.js';
import { SftpgoError, errorFromException, errorText } from '../lib/errors.js';
import { canDownload, downloadToComputer } from '../lib/files.js';
import { hasUnsaved } from '../lib/leave.js';
import { canMerge, mergePdfs } from '../lib/merge.js';
import { removeItem } from '../lib/shared.js';
import { signedName } from '../lib/sign.js';
import { copyInto, forEachEntry, freePath, moveInto } from '../lib/transfer.js';
import { NewMenu } from './new-menu.js';
import { PdfMenu } from './pdf-menu.js';
import { ImageMenu } from './image-menu.js';
import { canTurnInEditor, isToolImage } from '../lib/images.js';
import { canEditPhoto } from '../../shared/photo-editor/src/photo.js';
import { TagsMenu } from './tags-menu.js';
import { isPdf } from '../lib/shrink.js';
import { openTags } from './file-actions.js';

/** The ticked rows of the folder on screen; leaving the folder unticks them. */
export function useSelection(folder, entries) {
  const [paths, setPaths] = useState(() => new Set());
  useEffect(() => { setPaths(new Set()); }, [folder]);
  const picked = useMemo(() => entries.filter((e) => paths.has(e.path)), [entries, paths]);
  return {
    picked,
    marked: new Set(picked.map((e) => e.path)),
    toggle: (entry) => setPaths((s) => { const n = new Set(s); if (!n.delete(entry.path)) n.add(entry.path); return n; }),
    all: (list) => setPaths(new Set(list.map((e) => e.path))),
    clear: () => setPaths(new Set()),
  };
}

/** Ask for a folder to copy or move into; null when cancelled. */
export async function chooseFolder(api, verb, entries, start) {
  const t = api.i18n.t;
  const result = await api.ui.openDialog({
    title: t(`${verb}.title`, { name: entries.length === 1 ? entries[0].name : t('select.count', { count: entries.length }) }),
    slot: 'plugin-dialog', width: 560, extraProps: { view: 'folder', verb, start, items: entries.map((e) => ({ path: e.path, isDir: !!e.isDir })) },
  });
  return typeof result?.folder === 'string' ? result.folder : null;
}

export function useBulkActions({ api, client, connection, folder, changed, moved = () => {} }) {
  const t = api.i18n.t;
  const [busy, setBusy] = useState(null);
  const fail = (err) => { if (err?.code === 'cancelled') return; connection.report?.(err); api.toast.error(errorText(t, err)); };
  const run = async (kind, fn) => {
    setBusy(kind);
    try { await fn(); } catch (err) { fail(err); } finally { setBusy(null); changed(); }
  };
  const unsaved = () => { if (!hasUnsaved()) return false; api.toast.error(t('pane.saveFirst')); return true; };
  /** One message for the lot: what was done, and the first that wasn't. */
  const tell = ({ done, failed }, key, vars = {}) => {
    if (done) api.toast.success(t(key, { count: done, ...vars }));
    if (!failed.length) return;
    connection.report?.(failed[0].error);
    api.toast.error(t('select.failed', { name: failed[0].entry.name, message: errorText(t, failed[0].error), count: failed.length }));
  };
  const nameOf = (path) => (path === '/' ? t('browser.home') : path.split('/').pop());

  const moveTo = async (entries, to) => {
    if (unsaved()) return false;
    await run('move', async () => {
      const result = await forEachEntry(entries, (e) => moveInto(api, client, e, to));
      moved(entries);
      tell(result, 'select.moved', { folder: nameOf(to) });
    });
    return true;
  };
  return {
    busy,
    moveTo,
    async move(entries) { if (unsaved()) return; const to = await chooseFolder(api, 'move', entries, folder); if (to !== null) await moveTo(entries, to); },
    async copy(entries) {
      const to = await chooseFolder(api, 'copy', entries, folder);
      if (to === null) return;
      await run('copy', async () => tell(await forEachEntry(entries, (e) => copyInto(client, e, to)), 'select.copied', { folder: nameOf(to) }));
    },
    duplicate: (entries) => run('duplicate', async () => tell(await forEachEntry(entries, (e) => copyInto(client, e, folder)), 'select.duplicated')),
    zip: (entries) => run('zip', async () => {
      const bytes = await client.zip(entries.map((e) => e.path));
      const dest = await freePath(client, folder, `${t('select.archive')}.zip`);
      await client.upload(dest, bytes);
      api.toast.success(t('zip.made', { name: dest.split('/').pop() }));
    }),
    // In the order of the list; the result goes beside them, which are never written over (F47).
    merge: (entries) => run('merge', async () => {
      const total = entries.reduce((sum, e) => sum + (Number(e.size) || 0), 0);
      if (total > UPLOAD_LIMIT) { api.toast.error(t('merge.tooBig')); return; }
      const files = [];
      for (const e of entries) files.push({ name: e.name, bytes: await client.download(e) });
      let out;
      try { out = await mergePdfs(files); } catch (err) {
        api.toast.error(t(`merge.error.${err.reason === 'locked' ? 'locked' : 'damaged'}`, { name: err.fileName ?? '' }));
        return;
      }
      const dest = await freePath(client, folder, signedName(entries[0].name, t('merge.word')));
      await client.upload(dest, out);
      api.toast.success(t('merge.done', { name: dest.split('/').pop() }));
    }),
    download: (entries) => run('download', async () => {
      if (entries.length === 1 && canDownload(entries[0])) { await downloadToComputer(api, client, entries[0]); return; }
      const total = entries.reduce((sum, e) => sum + (Number(e.size) || 0), 0);
      if (total > DOWNLOAD_LIMIT) throw new SftpgoError('too_large', { detail: t('select.count', { count: entries.length }) });
      const content = await client.zip(entries.map((e) => e.path));
      try { await api.ui.downloadFile({ content, filename: `${t('select.archive')}.zip`, contentType: 'application/zip' }); }
      catch (err) { throw errorFromException(err); }
    }),
    tags: (entries) => run('tags', () => openTags(api, entries)),
    share: (entries) => run('share', async () => {
      const result = await api.ui.openDialog({
        title: t('share.title', { name: t('select.count', { count: entries.length }) }), slot: 'plugin-dialog', width: 520,
        extraProps: { view: 'share', paths: entries.map((e) => e.path), name: t('select.count', { count: entries.length }) },
      });
      if (result?.id) api.toast.success(t('share.made'));
    }),
    async remove(entries) {
      if (unsaved()) return;
      const ok = await api.ui.confirm({
        title: t('select.deleteTitle', { count: entries.length }), message: t('select.deleteText'),
        confirmLabel: t('files.delete'), cancelLabel: t('common.cancel'), danger: true,
      });
      if (!ok) return;
      await run('delete', async () => {
        const result = await forEachEntry(entries, (e) => removeItem(api, client, e));
        moved(entries);
        tell(result, 'select.deleted');
      });
    },
  };
}

/** `small`: icons only; `slim`: the list is beside the pane or on a phone. */
export function SelectionBar({ api, selection, actions, shown, lead = null, small = false, slim = false, labels = null, pdf = null, image = null }) {
  const t = api.i18n.t;
  const { picked } = selection;
  const busy = actions.busy;
  const button = (key, icon, label, onClick, compact = small) => h(ToolbarButton, { key, icon, label: t(label), compact, busy: busy === key, disabled: !!busy, onClick });
  // The PDF button: only when everything ticked is a PDF.
  const pdfItems = !picked.length || !picked.every(isPdf) ? [] : [
    ...(canMerge(picked) ? [{ id: 'merge', icon: 'files', label: t('merge.menu'), onSelect: () => void actions.merge(picked) }] : []),
    ...(picked.length === 1 && pdf ? [
      { id: 'sign', icon: 'signature', label: t('sign.button'), onSelect: () => pdf.sign(picked[0]) },
      { id: 'shrink', icon: 'arrows-minimize', label: t('pdf.shrink'), onSelect: () => pdf.shrink(picked[0]) },
      { id: 'pages', icon: 'file-export', label: t('pages.menu'), onSelect: () => pdf.extract(picked[0]) },
      { id: 'rotate', icon: 'rotate-clockwise', label: t('rotate.menu'), onSelect: () => pdf.rotate(picked[0]) },
    ] : []),
  ];
  // The Image button: a ticked picture (several: konbi/infra#57).
  const picture = picked.length === 1 && isToolImage(picked[0]) ? picked[0] : null;
  return h(Toolbar, null,
    lead,
    h(ToolbarButton, { icon: 'x', label: t('files.clearSelection'), compact: true, onClick: selection.clear }),
    h('span', { 'data-testid': 'selected-count', style: { whiteSpace: 'nowrap' } }, h(Text, { weight: 'medium' }, slim ? String(picked.length) : t('select.count', { count: picked.length }))),
    h(ToolbarSpacer, null),
    labels ? h(TagsMenu, { key: 'tags', api, all: labels.all, items: picked, changed: labels.changed, onNew: () => actions.tags(picked), compact: small, disabled: !!busy }) : null,
    pdfItems.length ? h(PdfMenu, { key: 'pdf', items: pdfItems, compact: small, busy: busy === 'merge', disabled: !!busy }) : null,
    picture && image ? h(ImageMenu, { key: 'image', api, compact: small, busy: image.busy, disabled: !!busy || image.busy,
      retouch: canEditPhoto(picture.name), onEdit: canTurnInEditor(picture) ? (tool) => image.retouch(picture, tool) : null, onTool: (tool) => image.tool(picture, tool) }) : null,
    button('move', 'folder-symlink', 'select.move', () => void actions.move(picked)),
    slim ? null : button('copy', 'copy', 'select.copy', () => void actions.copy(picked)),
    button('delete', 'trash', 'files.delete', () => void actions.remove(picked)),
    h(NewMenu, {
      label: t('select.more'),
      trigger: (m) => h(ToolbarButton, { icon: 'dots', label: t('select.more'), compact: true, busy: ['duplicate', 'zip', 'share', 'download'].includes(busy), disabled: !!busy, onClick: m.toggle }),
      items: [
        ...(slim ? [{ id: 'copy', icon: 'copy', label: t('select.copy'), onSelect: () => void actions.copy(picked) }] : []),
        { id: 'duplicate', icon: 'files', label: t('select.duplicate'), onSelect: () => void actions.duplicate(picked) },
        { id: 'zip', icon: 'archive', label: t('zip.compress'), onSelect: () => void actions.zip(picked) },
        { id: 'share', icon: 'share', label: t('files.share'), onSelect: () => void actions.share(picked) },
        { id: 'download', icon: 'download', label: t('files.download'), onSelect: () => void actions.download(picked) },
        ...(picked.length < shown.length ? [{ id: 'all', icon: 'square-check', label: t('select.all'), separated: true, onSelect: () => selection.all(shown) }] : []),
      ],
    }));
}
