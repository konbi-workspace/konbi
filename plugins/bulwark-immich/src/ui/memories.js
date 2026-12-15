// "On this day" (SPEC F14): Immich's memories for today (made by its nightly job), as a
// strip above the timeline: one card per year, opening its photos in the viewer.

import { createElement as h, useEffect, useState } from 'react';
import { toItem } from '../lib/immich.js';

/** Memories with pictures, newest year first, as { year, items }. */
export function onThisDay(memories, today = new Date()) {
  return (memories || [])
    .filter((m) => m && !m.isTrashed && Array.isArray(m.assets) && m.assets.length && m.data?.year)
    .map((m) => ({ id: m.id, year: Number(m.data.year), ago: today.getFullYear() - Number(m.data.year), items: m.assets.map(toItem) }))
    .filter((m) => m.ago > 0)
    .sort((a, b) => b.year - a.year);
}

export function Memories({ api, immich, thumbs, onOpen }) {
  const t = api.i18n.t;
  const [list, setList] = useState([]);
  useEffect(() => {
    const d = new Date();
    const day = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
    immich.memories(day).then((m) => setList(onThisDay(m)), () => setList([]));
  }, [immich]);
  if (!list.length) return null;
  return h('div', { 'data-testid': 'memories', style: { display: 'flex', gap: 12, padding: '12px 16px 4px', overflowX: 'auto', flex: 'none' } },
    list.map((m) => h('button', {
      key: m.id, type: 'button', onClick: () => onOpen(m.items, 0),
      style: { position: 'relative', width: 150, height: 100, flex: 'none', border: 0, padding: 0, borderRadius: 10, overflow: 'hidden', cursor: 'pointer', background: 'var(--color-muted)' },
    },
      h(MemoryCover, { immich, thumbs, id: m.items[0].id }),
      h('span', { style: { position: 'absolute', left: 8, bottom: 6, color: '#fff', fontWeight: 600, fontSize: 13, textShadow: '0 1px 3px rgba(0,0,0,.8)' } },
        t('memories.yearsAgo', { count: m.ago })))));
}

function MemoryCover({ immich, thumbs, id }) {
  const [url, setUrl] = useState(null);
  useEffect(() => {
    let live = true;
    thumbs.get(id, async () => ({ bytes: await immich.thumbnail(id), type: 'image/webp' })).then((u) => { if (live) setUrl(u); }, () => {});
    return () => { live = false; };
  }, [id]);
  return url ? h('img', { src: url, alt: '', style: { width: '100%', height: '100%', objectFit: 'cover', display: 'block' } }) : null;
}
