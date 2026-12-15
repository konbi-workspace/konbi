// Photos' side of the status figures (SPEC F18; the drawing is shared/photo-editor): at the foot
// of the left menu the space; under the view, the library's numbers and how many are listed or
// selected. The figures are Immich's.

import { createElement as h, useEffect, useState } from 'react';
import { StatusBar, UsageFooter } from '../../shared/photo-editor/src/status-bar.js';
import { toUsage } from '../lib/usage.js';

export { STATUS_HEIGHT } from '../../shared/photo-editor/src/status-bar.js';

/** {usage, stats} from Immich, asked again when `after` changes; each null while unknown. */
export function usePhotosFigures(immich, after) {
  const [found, setFound] = useState({ usage: null, stats: null });
  useEffect(() => {
    let live = true;
    // What can't be read keeps what was shown.
    immich.me().then((me) => { if (live) setFound((f) => ({ ...f, usage: toUsage(me) })); }, () => {});
    immich.statistics().then((stats) => { if (live) setFound((f) => ({ ...f, stats })); }, () => {});
    return () => { live = false; };
  }, [immich, after]);
  return found;
}

/** The foot of the left menu. */
export function PhotosUsage({ api, usage }) {
  return h(UsageFooter, { api, usage });
}

/** The bar under the view. `stats`: the library's numbers. `listed`: {count, picked} or null. */
export function PhotosStatus({ api, stats = null, listed }) {
  const t = api.i18n.t;
  return h(StatusBar, {
    api,
    notes: stats ? [t('status.library', { images: stats.images ?? 0, videos: stats.videos ?? 0 })] : [],
    count: listed ? listed.count : null, picked: !!listed?.picked,
  });
}
