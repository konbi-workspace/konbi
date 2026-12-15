// Drive's side of the status figures (SPEC F32; the drawing is shared/photo-editor): at the foot
// of the left menu the space from konbi's service and what Photos takes; under the list, the
// number of files in all, network folders and what the folder weighs. Without the service, the folder's figures only.

import { createElement as h, useEffect, useState } from 'react';
import { StatusBar, UsageFooter, counted } from '../../shared/photo-editor/src/status-bar.js';
import { formatSize } from '../lib/format.js';
import { projectsClient } from '../lib/projects.js';
import { weigh } from '../lib/usage.js';

export { STATUS_HEIGHT } from '../../shared/photo-editor/src/status-bar.js';

/** The person's space, asked again whenever `listing` or `reload` changes; null while unknown. */
export function useUsage(api, listing, reload) {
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
  }, [api, listing, reload]);
  return usage;
}

/** The foot of the left menu. */
export function DriveUsage({ api, usage }) {
  const t = api.i18n.t;
  return h(UsageFooter, {
    api, usage,
    details: usage?.photos ? [t('status.photos', { size: formatSize(usage.photos, api.i18n.getLocale?.()) })] : [],
  });
}

/** The bar under the list. `entries`: the folder's, null when they aren't what is listed (a
 * search, loading). `picked`: the ticked ones. `network`: inside a network folder.
 * `usage`: the person's space, for the number of files in all. */
export function DriveStatus({ api, usage = null, entries = null, picked = [], network = false }) {
  const t = api.i18n.t;
  const listed = picked.length ? picked : entries;
  const here = listed ? weigh(listed) : null;
  return h(StatusBar, {
    api,
    notes: [usage?.files != null ? counted(t, 'status.files', usage.files) : null, network ? t('status.network') : null],
    count: here ? here.count : null, picked: picked.length > 0, size: here?.size ?? 0, sizeNote: t('status.sizeNote'),
  });
}
