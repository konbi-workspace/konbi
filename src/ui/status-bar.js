// Drive's side of the status bar (SPEC F32; the bar itself is shared/photo-editor): the space
// from konbi's service, what Photos takes, network folders, and what the folder weighs.
// Without the service, the folder's figures only.

import { createElement as h, useEffect, useState } from 'react';
import { StatusBar, counted } from '../../shared/photo-editor/src/status-bar.js';
import { formatSize } from '../lib/format.js';
import { projectsClient } from '../lib/projects.js';
import { weigh } from '../lib/usage.js';

export { STATUS_HEIGHT } from '../../shared/photo-editor/src/status-bar.js';

/** The person's space, asked again whenever `after` changes; null while unknown. */
export function useUsage(api, after) {
  const [usage, setUsage] = useState(null);
  useEffect(() => {
    let live = true;
    (async () => {
      try {
        const service = await projectsClient(api);
        const found = service ? await service.usage() : null;
        if (live) setUsage(Number.isFinite(found?.used) ? found : null);
      } catch { /* keep what was shown */ }
    })();
    return () => { live = false; };
  }, [api, after]);
  return usage;
}

/** `entries`: the folder's, null when they aren't what is listed (a search, loading).
 * `picked`: the ticked ones. `network`: inside a network folder. `short`: little room. */
export function DriveStatus({ api, usage, entries = null, picked = [], network = false, short = false }) {
  const t = api.i18n.t;
  const listed = picked.length ? picked : entries;
  const here = listed ? weigh(listed) : null;
  return h(StatusBar, {
    api, usage, short,
    details: usage ? [
      usage.photos ? t('status.photos', { size: formatSize(usage.photos, api.i18n.getLocale?.()) }) : null,
      usage.files != null ? counted(t, 'status.files', usage.files) : null,
    ] : [],
    notes: network ? [t('status.network')] : [],
    count: here ? here.count : null, picked: picked.length > 0, size: here?.size ?? 0, sizeNote: t('status.sizeNote'),
  });
}
