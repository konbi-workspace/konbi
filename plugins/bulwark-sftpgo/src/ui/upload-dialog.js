// Upload to an SFTPGo folder, in a dialog. A dialog because Bulwark's own
// file-drop overlay covers every page while files are dragged in from
// outside, and steps aside only while a dialog is open: so drag and drop
// works here, and Choose files works everywhere.

import { createElement as h, useEffect, useRef, useState } from 'react';
import { Button, DialogButtons, List, ListRow, ProgressBar, Row, RowAction, Stack, Text } from '@plugin-host/ui';
import { UPLOAD_LIMIT } from '../lib/client.js';
import { SftpgoError, errorText } from '../lib/errors.js';
import { formatSize } from '../lib/format.js';
import { sendFile, sendFolder, startFolder } from '../lib/upload-run.js';
import { droppedEntries, fromInput, groupFolders, readEntries } from '../lib/upload-tree.js';

const zone = (active) => ({
  border: `2px dashed ${active ? 'var(--color-primary)' : 'var(--color-border)'}`, borderRadius: 10,
  background: active ? 'color-mix(in srgb, var(--color-primary) 8%, transparent)' : 'transparent',
  padding: '28px 16px', display: 'flex', flexDirection: 'column', alignItems: 'center', gap: 10, textAlign: 'center',
});

function JobRow({ api, job, onCancel, onRetry }) {
  const t = api.i18n.t;
  const locale = api.i18n.getLocale?.();
  const counted = job.folder ? t('upload.counted', { done: job.count ?? 0, total: job.folder.files.length }) : '';
  const subtitle = job.state === 'running'
    ? h(Stack, { gap: 1 },
      [counted, t('files.uploading', { loaded: formatSize(job.loaded, locale), total: formatSize(job.total, locale) })].filter(Boolean).join(' · '),
      h(ProgressBar, { value: job.total ? job.loaded / job.total : null, label: job.file.name }))
    : job.state === 'queued' ? t('files.queued')
      : job.state === 'done' ? [t('files.uploadedTo', { path: job.dest }), counted, job.skipped ? t('upload.skipped', { count: job.skipped }) : ''].filter(Boolean).join(' · ')
        : job.state === 'cancelled' ? t('files.uploadCancelled') : errorText(t, job.error);
  const actions = job.state === 'running' || job.state === 'queued'
    ? h(RowAction, { icon: 'x', label: t('common.cancel'), onClick: () => onCancel(job) })
    : job.state === 'error' || job.state === 'cancelled' ? h(RowAction, { icon: 'refresh', label: t('common.retry'), onClick: () => onRetry(job) }) : null;
  return h(ListRow, { title: job.file.name, icon: job.state === 'done' ? 'circle-check' : job.folder ? 'folder' : job.file.name, folder: !!job.folder, subtitle, actions });
}

export function UploadDialog({ api, client, onResult, report, folder = '/' }) {
  const t = api.i18n.t;
  const [jobs, setJobs] = useState([]);
  const [over, setOver] = useState(false);
  const inputRef = useRef(null);
  const controllers = useRef(new Map());
  const queue = useRef(Promise.resolve());
  const done = useRef(0);
  const progress = useRef(new Map());                   // a folder's, so that Retry goes on from there
  const folderInput = useRef(null);
  useEffect(() => () => { for (const c of controllers.current.values()) c.abort(); }, []);

  const update = (id, patch) => setJobs((list) => list.map((j) => (j.id === id ? { ...j, ...patch } : j)));
  const runJob = async (job) => {
    const controller = controllers.current.get(job.id);
    if (!controller) return; // cancelled while waiting
    update(job.id, { state: 'running', loaded: 0, error: null });
    try {
      if (job.folder) { await runFolder(job, controller.signal); return; }
      const dest = await sendFile(client, folder, job.file, { signal: controller.signal, onProgress: (loaded, total) => update(job.id, { loaded, total }) });
      done.current += 1;
      update(job.id, { state: 'done', loaded: job.file.size, dest });
    } catch (err) {
      if (controller.signal.aborted || (err instanceof SftpgoError && err.code === 'cancelled')) update(job.id, { state: 'cancelled' });
      else { report?.(err); update(job.id, { state: 'error', error: err }); }
    } finally {
      controllers.current.delete(job.id);
    }
  };
  // A whole folder (F27): under a free name, keeping what is inside as it was.
  const runFolder = async (job, signal) => {
    const { folder: tree } = job;
    const at = progress.current.get(job.id) ?? await startFolder(client, folder, tree);
    progress.current.set(job.id, at);
    await sendFolder(client, tree, at, { signal, onProgress: (count, loaded) => update(job.id, { count, loaded }) });
    done.current += 1;
    update(job.id, { state: 'done', loaded: job.total, count: tree.files.length - at.skipped, skipped: at.skipped, dest: at.top });
  };
  // One at a time: the proxy may refuse parallel uploads.
  const enqueue = (job) => {
    controllers.current.set(job.id, new AbortController());
    queue.current = queue.current.catch(() => {}).then(() => runJob(job));
  };
  const addFiles = (files) => {
    const added = [...files].map((file) => ({ id: `${Date.now()}-${Math.random()}`, file, state: 'queued', loaded: 0, total: file.size }));
    if (!added.length) return;
    setJobs((list) => [...list, ...added]);
    added.forEach(enqueue);
  };
  /** What a folder input or a drop of folders gave. */
  const addTree = (items, empty = []) => {
    const { folders, loose } = groupFolders(items, empty);
    addFiles(loose);
    const added = folders.map((tree) => ({ id: `${Date.now()}-${Math.random()}`, folder: tree, file: { name: tree.name }, state: 'queued', loaded: 0, count: 0, total: tree.files.reduce((sum, f) => sum + (f.file.size <= UPLOAD_LIMIT ? f.file.size : 0), 0) }));
    if (!added.length) return;
    setJobs((list) => [...list, ...added]);
    added.forEach(enqueue);
  };
  const drop = (data) => {
    const entries = droppedEntries(data);               // now: the drop's data goes with the event
    if (!entries) { if (data?.files?.length) addFiles(data.files); return; }
    readEntries(entries).then(({ items, empty }) => addTree(items, empty), (err) => api.toast.error(errorText(t, err)));
  };
  const cancel = (job) => {
    const c = controllers.current.get(job.id);
    if (!c) return;
    c.abort();
    if (job.state === 'queued') { controllers.current.delete(job.id); update(job.id, { state: 'cancelled' }); }
  };
  const busy = jobs.some((j) => j.state === 'running' || j.state === 'queued');

  return h(Stack, { gap: 4 },
    h('div', {
      style: zone(over),
      onDragEnter: (e) => { e.preventDefault(); setOver(true); },
      onDragOver: (e) => { e.preventDefault(); if (e.dataTransfer) e.dataTransfer.dropEffect = 'copy'; setOver(true); },
      onDragLeave: (e) => { if (!e.currentTarget.contains(e.relatedTarget)) setOver(false); },
      onDrop: (e) => { e.preventDefault(); setOver(false); drop(e.dataTransfer); },
      'data-testid': 'sftpgo-drop-zone',
    },
    h(Text, { weight: 'medium' }, t('upload.drop')),
    h(Text, { tone: 'muted', size: 'xs' }, t('upload.limit', { folder, limit: formatSize(UPLOAD_LIMIT, api.i18n.getLocale?.()) })),
    h(Row, { gap: 2, justify: 'center' },
      h(Button, { icon: 'upload', onClick: () => inputRef.current?.click() }, t('upload.choose')),
      h(Button, { icon: 'folder-up', variant: 'secondary', onClick: () => folderInput.current?.click() }, t('upload.chooseFolder')))),
    h('input', {
      ref: folderInput, type: 'file', webkitdirectory: '', multiple: true, hidden: true, 'aria-hidden': 'true', tabIndex: -1, 'data-testid': 'drive-folder-input',
      onChange: (e) => { if (e.target.files?.length) addTree(fromInput(e.target.files)); e.target.value = ''; },
    }),
    h('input', {
      ref: inputRef, type: 'file', multiple: true, hidden: true, 'aria-hidden': 'true', tabIndex: -1, 'data-testid': 'sftpgo-upload-input',
      onChange: (e) => { if (e.target.files?.length) addFiles(e.target.files); e.target.value = ''; },
    }),
    jobs.length ? h(List, { label: t('upload.list') }, jobs.map((job) => h(JobRow, { key: job.id, api, job, onCancel: cancel, onRetry: enqueue }))) : null,
    h(DialogButtons, {
      buttons: [{ id: 'close', label: busy ? t('upload.closeWhenDone') : t('common.close'), variant: 'primary', disabled: busy }],
      onClick: () => { if (!busy) onResult({ uploaded: done.current }); },
    }));
}
