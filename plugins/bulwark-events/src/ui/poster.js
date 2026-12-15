// A film's poster; nothing is shown while it loads or when it can't be had.
import { createElement as h, useEffect, useState } from 'react';
import { getApi } from '../lib/host.js';
import { posterUrl } from '../lib/movies.js';

export function Poster({ path }) {
  const [src, setSrc] = useState(null);
  useEffect(() => { let live = true; void posterUrl(getApi(), path).then((s) => { if (live) setSrc(s); }); return () => { live = false; }; }, [path]);
  return src ? h('img', { src, alt: '', style: { width: '100%', height: 200, objectFit: 'cover', borderRadius: 8, display: 'block' } }) : null;
}
