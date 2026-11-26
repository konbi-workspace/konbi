// F3: the offer shown when a large file is attached: upload it to SFTPGo and
// put a link in the message instead. After Bulwark's Nextcloud plugin (AGPL-3.0).

import { createElement as h, useEffect, useRef, useState } from 'react';
import { Alert, DialogButtons, Heading, ProgressBar, Stack, Text } from '@plugin-host/ui';
import { UPLOAD_LIMIT } from '../lib/client.js';
import { SftpgoError, errorText } from '../lib/errors.js';
import { formatSize } from '../lib/format.js';
import { offloadFile, offloadFolder } from '../lib/offload.js';
import { defaultShareOptions } from '../lib/shares.js';
import { ShareOptions, shareOptionsValid } from './share-options.js';

export function OffloadDialog({ api, client, onResult, report, fileId, name, size }) {
  const t = api.i18n.t;
  const locale = api.i18n.getLocale?.();
  const [share, setShare] = useState(() => defaultShareOptions(api.plugin?.settings));
  const [state, setState] = useState({ phase: 'ask' });
  const abortRef = useRef(null);
  const folder = offloadFolder(api.plugin?.settings);
  const tooBig = size > UPLOAD_LIMIT;

  useEffect(() => () => abortRef.current?.abort(), []);

  const start = async () => {
    const controller = new AbortController();
    abortRef.current = controller;
    setState({ phase: 'upload', loaded: 0, total: size });
    try {
      const file = await api.upfiles.get(fileId);
      if (!file) throw new SftpgoError('not_found');
      onResult(await offloadFile(api, client, file, {
        share, folder, signal: controller.signal,
        onProgress: (loaded, total) => setState({ phase: 'upload', loaded, total: total || size }),
      }));
    } catch (err) {
      if (controller.signal.aborted || (err instanceof SftpgoError && err.code === 'cancelled')) { setState({ phase: 'stopped' }); return; }
      report?.(err);
      setState({ phase: 'error', error: err });
    }
  };

  const uploading = state.phase === 'upload';
  const buttons = uploading
    ? [{ id: 'stop', label: t('common.cancel'), variant: 'secondary' }, { id: 'upload', label: t('offload.upload'), variant: 'primary', busy: true }]
    : [
      { id: 'leave', label: t('offload.leaveOut'), variant: 'secondary' },
      { id: 'normal', label: t('offload.attachNormally'), variant: tooBig ? 'primary' : 'secondary' },
      ...(tooBig ? [] : [{ id: 'upload', label: state.phase === 'ask' ? t('offload.upload') : t('offload.again'), variant: 'primary', disabled: !shareOptionsValid(share) }]),
    ];
  const click = (id) => {
    if (id === 'stop') abortRef.current?.abort();
    else if (id === 'normal') onResult({ action: 'attach' });
    else if (id === 'leave') onResult(null);
    else if (id === 'upload' && !uploading) void start();
  };

  return h(Stack, { gap: 4 },
    h(Stack, { gap: 1 },
      h(Text, null, t('offload.intro', { name, size: formatSize(size, locale) })),
      tooBig ? null : h(Text, { tone: 'muted', size: 'xs' }, t('offload.folder', { folder }))),
    tooBig ? h(Alert, { tone: 'info', icon: 'info-circle' }, t('offload.tooBig', { limit: formatSize(UPLOAD_LIMIT, locale) })) : null,
    uploading || tooBig ? null : h(Stack, { gap: 3 }, h(Heading, { level: 4 }, t('share.options')), h(ShareOptions, { api, value: share, onChange: setShare })),
    uploading ? h(Stack, { gap: 2 },
      h(Text, { size: 'xs' }, t('offload.uploading', { loaded: formatSize(state.loaded, locale), total: formatSize(state.total, locale) })),
      h(ProgressBar, { value: state.total ? state.loaded / state.total : null, label: t('picker.progress') })) : null,
    state.phase === 'stopped' ? h(Alert, { tone: 'info', icon: 'player-pause' }, t('offload.stopped')) : null,
    state.phase === 'error' ? h(Alert, { tone: 'danger', icon: 'alert-triangle' }, errorText(t, state.error)) : null,
    h(DialogButtons, { buttons, onClick: click }));
}
