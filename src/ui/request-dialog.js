// F5 "Request files…" in the composer's Options menu: a folder and an upload link.

import { createElement as h, useState } from 'react';
import { Alert, DialogButtons, Field, Heading, Input, Stack, Text } from '@plugin-host/ui';
import { errorText } from '../lib/errors.js';
import { defaultShareOptions } from '../lib/shares.js';
import { createRequest, requestRoot, suggestedName } from '../lib/requests.js';
import { ShareOptions, shareOptionsValid } from './share-options.js';

export function RequestDialog({ api, client, onResult, report }) {
  const t = api.i18n.t;
  const root = requestRoot(api.plugin?.settings);
  const [name, setName] = useState(suggestedName);
  const [maxUses, setMaxUses] = useState('');
  const [options, setOptions] = useState(() => defaultShareOptions(api.plugin?.settings));
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState(null);

  const create = async () => {
    setBusy(true); setError(null);
    try {
      onResult({ action: 'request', link: await createRequest(client, { root, name, options, maxUses: Number(maxUses) || 0 }) });
    } catch (err) {
      report?.(err); setError(err); setBusy(false);
    }
  };
  return h(Stack, { gap: 4 },
    h(Text, null, t('request.intro')),
    h(Field, { label: t('request.folder'), hint: t('request.folderHint', { root }) },
      h(Input, { value: name, onChange: (e) => setName(e.target.value) })),
    h(Heading, { level: 4 }, t('share.options')),
    h(ShareOptions, { api, value: options, onChange: setOptions }),
    h(Field, { label: t('request.maxUses'), hint: t('request.maxUsesHint') },
      h(Input, { type: 'number', min: 0, value: maxUses, onChange: (e) => setMaxUses(e.target.value) })),
    error ? h(Alert, { tone: 'danger', icon: 'alert-triangle' }, errorText(t, error)) : null,
    h(DialogButtons, {
      buttons: [
        { id: 'cancel', label: t('common.cancel'), variant: 'secondary' },
        { id: 'create', label: t('request.create'), variant: 'primary', busy, disabled: busy || !name.trim() || !shareOptionsValid(options) },
      ],
      onClick: (id) => { if (id === 'cancel') onResult(null); else if (!busy) void create(); },
    }));
}
