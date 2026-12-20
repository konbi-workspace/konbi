// "Compress", beside a heavy picture or PDF of the message being written (SPEC F53).

import { createElement as h, useEffect, useState } from 'react';
import { compressAttachment, kindOf } from '../lib/compress.js';
import { shrinkError } from '../lib/shrink.js';
import { projectsClient } from '../lib/projects.js';
import { formatSize } from '../lib/format.js';

const STYLE = {
  border: 0, background: 'transparent', padding: '0 2px', minHeight: 24, whiteSpace: 'nowrap',
  fontSize: 12, fontWeight: 500, color: 'var(--color-primary)', cursor: 'pointer',
};

export function CompressButton({ api, attachment, composerId }) {
  const t = api.i18n.t;
  const locale = api.i18n.getLocale?.();
  const kind = attachment ? kindOf(attachment) : null;
  const [busy, setBusy] = useState(false);
  const [finished, setFinished] = useState(null);   // the file this has nothing more to do on
  const [service, setService] = useState(null);

  // A PDF needs the server: no button where there is none.
  useEffect(() => {
    let live = true;
    if (kind === 'pdf') projectsClient(api).then((s) => { if (live) setService(s); });
    return () => { live = false; };
  }, [api, kind]);

  const key = attachment ? `${attachment.id} ${attachment.size}` : '';
  if (!kind || !composerId || finished === key || (kind === 'pdf' && !service)) return null;

  const run = async () => {
    setBusy(true);
    try {
      const { before, after } = await compressAttachment(api, service, composerId, attachment);
      if (after) {
        api.toast.success(t('compress.done', { name: attachment.name, before: formatSize(before, locale), after: formatSize(after, locale) }));
        setFinished(`${attachment.id} ${after}`);
      } else {
        api.toast.success(t('compress.nothing', { name: attachment.name }));
        setFinished(key);
      }
    } catch (err) {
      api.toast.error(t(err.reason ? shrinkError(err.reason) : 'compress.failed'));
    }
    setBusy(false);
  };

  return h('button', {
    type: 'button', onClick: run, disabled: busy, style: { ...STYLE, cursor: busy ? 'default' : 'pointer' },
    'aria-label': t('compress.named', { name: attachment.name }),
  }, t(busy ? 'compress.working' : 'compress.run'));
}
