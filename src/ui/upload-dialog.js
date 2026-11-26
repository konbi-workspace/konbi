// Upload to an SFTPGo folder, in a dialog. A dialog because Bulwark's own
// file-drop overlay covers every page while files are dragged in from
// outside, and steps aside only while a dialog is open: so drag and drop
// works here, and Choose files works everywhere.

import { createElement as h, useEffect, useRef, useState } from 'react';
import { Button, DialogButtons, List, ListRow, ProgressBar, RowAction, Stack, Text } from '@plugin-host/ui';
import { UPLOAD_LIMIT } from '../lib/client.js';
import { SftpgoError, errorText } from '../lib/errors.js';
import { formatSize } from '../lib/format.js';
import { cleanName } from '../lib/paths.js';
import { planUpload } from '../lib/save.js';

const zone = (active) => ({
  border: `2px dashed ${active ? 'var(--color-primary)' : 'var(--color-border)'}`, borderRadius: 10,
  background: active ? 'color-mix(in srgb, var(--color-primary) 8%, transparent)' : 'transparent',
  padding: '28px 16px', display: 'flex', flexDirection: 'column', alignItems: 'center', gap: 10, textAlign: 'center',
});

function JobRow({ api, job, onCancel, onRetry }) {
  const t = api.i18n.t;
  const locale = api.i18n.getLocale?.();
  const subtitle = job.state === 'running'
    ? h(Stack, { gap: 1 },
      t('files.uploading', { loaded: formatSize(job.loaded, locale), total: formatSize(job.total, locale) }),
      h(ProgressBar, { value: job.total ? job.loaded / job.total : null, label: job.file.name }))
    : job.state === 'queued' ? t('files.queued')
      : job.state === 'done' ? t('files.uploadedTo', { path: job.dest })
        : job.state === 'cancelled' ? t('files.uploadCancelled') : errorText(t, job.error);
  const actions = job.state === 'running' || job.state === 'queued'
    ? h(RowAction, { icon: 'x', label: t('common.cancel'), onClick: () => onCancel(job) })
    : job.state === 'error' || job.state === 'cancelled' ? h(RowAction, { icon: 'refresh', label: t('common.retry'), onClick: () => onRetry(job) }) : null;
  return h(ListRow, { title: job.file.name, icon: job.state === 'done' ? 'circle-check' : job.file.name, subtitle, actions });
}

export function UploadDialog({ api, client, onResult, report, folder = '/' }) {
  const t = api.i18n.t;
  const [jobs, setJobs] = useState([]);
  const [over, setOver] = useState(false);
  const inputRef = useRef(null);
  const controllers = useRef(new Map());
  const queue = useRef(Promise.resolve());
  const done = useRef(0);
  useEffect(() => () => { for (const c of controllers.current.values()) c.abort(); }, []);

  const update = (id, patch) => setJobs((list) => list.map((j) => (j.id === id ? { ...j, ...patch } : j)));
  const runJob = async (job) => {
    const controller = controllers.current.get(job.id);
    if (!controller) return; // cancelled while waiting
    update(job.id, { state: 'running', loaded: 0, error: null });
    try {
      if (job.file.size > UPLOAD_LIMIT) throw new SftpgoError('too_large_upload', { detail: job.file.name });
      const dest = await planUpload(client, folder, cleanName(job.file.name));
      // Send the bytes, not the File: a File chosen or dropped in this null-origin frame is
      // backed by a file on disk, and handing it to the host page (another process) makes
      // Chrome kill the tab (RESULT_CODE_KILLED_BAD_MESSAGE).
      const bytes = await job.file.arrayBuffer();
      await client.upload(dest, bytes, { signal: controller.signal, onProgress: (loaded, total) => update(job.id, { loaded, total: total || job.file.size }) });
      done.current += 1;
      update(job.id, { state: 'done', loaded: job.file.size, dest });
    } catch (err) {
      if (controller.signal.aborted || (err instanceof SftpgoError && err.code === 'cancelled')) update(job.id, { state: 'cancelled' });
      else { report?.(err); update(job.id, { state: 'error', error: err }); }
    } finally {
      controllers.current.delete(job.id);
    }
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
      onDrop: (e) => { e.preventDefault(); setOver(false); if (e.dataTransfer?.files?.length) addFiles(e.dataTransfer.files); },
      'data-testid': 'sftpgo-drop-zone',
    },
    h(Text, { weight: 'medium' }, t('upload.drop')),
    h(Text, { tone: 'muted', size: 'xs' }, t('upload.limit', { folder, limit: formatSize(UPLOAD_LIMIT, api.i18n.getLocale?.()) })),
    h(Button, { icon: 'upload', onClick: () => inputRef.current?.click() }, t('upload.choose'))),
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
