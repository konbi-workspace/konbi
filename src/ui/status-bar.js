// Photos' side of the status figures (SPEC F18; the drawing is shared/photo-editor): at the foot
// of the left menu the space and the library's numbers from Immich; under the view, how many are
// listed or selected.

import { createElement as h, useEffect, useState } from 'react';
import { StatusBar, UsageFooter } from '../../shared/photo-editor/src/status-bar.js';
import { toUsage } from '../lib/usage.js';

export { STATUS_HEIGHT } from '../../shared/photo-editor/src/status-bar.js';

/** The foot of the left menu. `after`: asked again when it changes. */
export function PhotosUsage({ api, immich, after }) {
  const t = api.i18n.t;
  const [found, setFound] = useState({ usage: null, stats: null });
  useEffect(() => {
    let live = true;
    // What can't be read keeps what was shown.
    immich.me().then((me) => { if (live) setFound((f) => ({ ...f, usage: toUsage(me) })); }, () => {});
    immich.statistics().then((stats) => { if (live) setFound((f) => ({ ...f, stats })); }, () => {});
    return () => { live = false; };
  }, [immich, after]);
  const { usage, stats } = found;
  return h(UsageFooter, {
    api, usage,
    details: stats ? [t('status.library', { images: stats.images ?? 0, videos: stats.videos ?? 0 })] : [],
  });
}

/** The bar under the view. `listed`: {count, picked} or null. */
export function PhotosStatus({ api, listed }) {
  return h(StatusBar, { api, count: listed ? listed.count : null, picked: !!listed?.picked });
}
