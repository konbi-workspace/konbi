// "Share link…" on the Files page: options, then the new link to copy.

import { createElement as h, useState } from 'react';
import { Alert, DialogButtons, Stack, Text } from '@plugin-host/ui';
import { errorText } from '../lib/errors.js';
import { defaultShareOptions, shareEntries } from '../lib/shares.js';
import { CopyField } from './copy-field.js';
import { ShareOptions, shareOptionsValid } from './share-options.js';

export function ShareDialog({ api, client, onResult, report, path, name, isDir }) {
  const t = api.i18n.t;
  const [options, setOptions] = useState(() => defaultShareOptions(api.plugin?.settings));
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState(null);
  const [link, setLink] = useState(null);

  const create = async () => {
    setBusy(true); setError(null);
    try {
      const [made] = await shareEntries(client, [{ path, name, isDir }], options);
      setLink(made);
    } catch (err) {
      report?.(err); setError(err);
    } finally {
      setBusy(false);
    }
  };

  if (link) {
    return h(Stack, { gap: 4 },
      h(CopyField, { api, label: t('share.link'), hint: t('share.linkReady'), value: link.url }),
      link.password ? h(CopyField, { api, label: t('share.password'), hint: t('share.sendSeparately'), value: link.password }) : null,
      h(DialogButtons, { buttons: [{ id: 'close', label: t('common.close'), variant: 'primary' }], onClick: () => onResult({ id: link.id, url: link.url }) }));
  }
  return h(Stack, { gap: 4 },
    h(Text, null, t(isDir ? 'share.introFolder' : 'share.intro', { name })),
    h(ShareOptions, { api, value: options, onChange: setOptions, inMessage: false }),
    error ? h(Alert, { tone: 'danger', icon: 'alert-triangle' }, errorText(t, error)) : null,
    h(DialogButtons, {
      buttons: [
        { id: 'cancel', label: t('common.cancel'), variant: 'secondary' },
        { id: 'create', label: t('share.create'), variant: 'primary', busy, disabled: busy || !shareOptionsValid(options) },
      ],
      onClick: (id) => { if (id === 'cancel') onResult(null); else if (!busy) void create(); },
    }));
}
