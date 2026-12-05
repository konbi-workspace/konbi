// Photos' side of the status bar (SPEC F18; the bar itself is shared/photo-editor): the space
// and the library's numbers from Immich, and how many are listed or selected.

import { createElement as h, useEffect, useState } from 'react';
import { StatusBar } from '../../shared/photo-editor/src/status-bar.js';
import { toUsage } from '../lib/usage.js';

export { STATUS_HEIGHT } from '../../shared/photo-editor/src/status-bar.js';

/** `after`: asked again when it changes. `listed`: {count, picked} or null. */
export function PhotosStatus({ api, immich, after, listed, short = false }) {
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
  return h(StatusBar, {
    api, usage, short,
    details: stats ? [t('status.library', { images: stats.images ?? 0, videos: stats.videos ?? 0 })] : [],
    count: listed ? listed.count : null, picked: !!listed?.picked,
  });
}
