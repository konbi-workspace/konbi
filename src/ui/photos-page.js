// The Photos app (POC): the timeline, newest first, month by month, as justified rows
// of thumbnails; a month loads when it nears the screen, a thumbnail when it's visible.
// Click opens the viewer (picture or small video).

import { createElement as h, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Alert, Button, Loading, Page, Text } from '@plugin-host/ui';
import { getApi } from '../lib/host.js';
import { createImmich, bucketAssets } from '../lib/immich.js';
import { createThumbs } from '../lib/thumbs.js';
import { justify, rowsHeight, monthLabel } from '../lib/layout.js';
import { Viewer } from './viewer.js';

const GAP = 4;
const TARGET = 180;

export function PhotosPage() {
  const api = getApi();
  const t = api.i18n.t;
  const [config, setConfig] = useState(null);
  useEffect(() => { Promise.resolve(api.config?.get?.()).then((c) => setConfig(c || {})).catch(() => setConfig({})); }, []);
  if (config === null) return h(Page, null, h(Loading, { label: t('app.loading') }));
  if (!config.immichUrl) return h(Page, null, h(Alert, { tone: 'warning' }, t('app.notSet')));
  return h(Timeline, { api, base: config.immichUrl });
}

function Timeline({ api, base }) {
  const t = api.i18n.t;
  const locale = api.i18n.getLocale?.();
  const thumbs = useMemo(() => createThumbs(async (x) => x), []);
  const immich = useMemo(() => createImmich(api, base, { onWait: () => thumbs.noteWait() }), [base]);
  const [buckets, setBuckets] = useState(null);
  const [error, setError] = useState(null);
  const [months, setMonths] = useState({});        // timeBucket -> assets[]
  const [width, setWidth] = useState(0);
  const [open, setOpen] = useState(null);          // { list, index }
  const [stats, setStats] = useState(thumbs.stats());
  const scrollRef = useRef(null);
  const loadingMonths = useRef(new Set());

  const load = useCallback(async () => {
    setError(null); setBuckets(null);
    try { setBuckets(await immich.buckets()); } catch (err) { setError(err); }
  }, [immich]);
  useEffect(() => { void load(); }, [load]);
  useEffect(() => thumbs.onStats(setStats), [thumbs]);
  useEffect(() => {
    const el = scrollRef.current;
    if (!el) return undefined;
    const ro = new ResizeObserver(() => setWidth(el.clientWidth - 32));
    ro.observe(el); setWidth(el.clientWidth - 32);
    return () => ro.disconnect();
  }, [buckets !== null]);

  const loadMonth = useCallback(async (tb) => {
    if (loadingMonths.current.has(tb)) return;
    loadingMonths.current.add(tb);
    try {
      const assets = bucketAssets(await immich.bucket(tb));
      setMonths((m) => ({ ...m, [tb]: assets }));
    } catch (err) { loadingMonths.current.delete(tb); setError(err); }
  }, [immich]);

  if (error) return h(Page, null, h(Alert, { tone: 'danger' }, t('app.error', { message: error.message })), h(Button, { onClick: () => void load() }, t('app.retry')));
  if (buckets === null) return h(Page, null, h(Loading, { label: t('app.loading') }));
  const all = buckets.flatMap((b) => months[b.timeBucket] || []);
  const total = buckets.reduce((a, b) => a + b.count, 0);

  return h('div', { style: { display: 'flex', flexDirection: 'column', height: '100%', background: 'var(--color-background)', color: 'var(--color-foreground)' } },
    h('div', { style: { display: 'flex', alignItems: 'center', gap: 12, height: 56, padding: '0 16px', borderBottom: '1px solid var(--color-border)', flex: 'none' } },
      h(Text, { weight: 'semibold' }, t('app.title')),
      h(Text, { tone: 'muted', size: 'sm' }, t('app.count', { count: total }))),
    h('div', { ref: scrollRef, 'data-testid': 'photos-scroll', style: { flex: 1, overflowY: 'auto', overflowX: 'hidden', padding: '8px 16px 24px', minHeight: 0 } },
      total === 0 ? h(Text, { tone: 'muted' }, t('app.empty')) : null,
      width > 0 ? buckets.map((b) => h(Month, {
        key: b.timeBucket, bucket: b, assets: months[b.timeBucket], width, locale, root: scrollRef, thumbs, immich,
        onNear: () => void loadMonth(b.timeBucket),
        onOpen: (id) => { const i = all.findIndex((a) => a.id === id); setOpen({ list: all, index: Math.max(0, i) }); },
      })) : null),
    h('div', { 'data-testid': 'photos-stats', style: { flex: 'none', padding: '4px 16px', fontSize: 12, color: 'var(--color-muted-foreground)', borderTop: '1px solid var(--color-border)' } },
      t('stats', { loaded: stats.loaded, avg: stats.loaded ? Math.round(stats.ms / stats.loaded) : 0, waits: stats.waits })),
    open ? h(Viewer, { api, immich, list: open.list, index: open.index, onIndex: (i) => setOpen((o) => ({ ...o, index: i })), onClose: () => setOpen(null) }) : null);
}

/** One month: a placeholder of about the right height until its assets are loaded. */
function Month({ bucket, assets, width, locale, root, thumbs, immich, onNear, onOpen }) {
  const ref = useRef(null);
  useEffect(() => {
    if (assets) return undefined;
    const io = new IntersectionObserver((es) => { if (es.some((e) => e.isIntersecting)) onNear(); }, { root: root.current, rootMargin: '1200px 0px' });
    io.observe(ref.current);
    return () => io.disconnect();
  }, [!!assets]);
  const rows = useMemo(() => assets ? justify(assets.map((a) => a.ratio), width, { target: TARGET, gap: GAP }) : null, [assets, width]);
  const guess = Math.ceil(bucket.count / Math.max(1, Math.floor(width / (TARGET * 1.3)))) * (TARGET + GAP);
  return h('section', { ref, style: { marginBottom: 20 } },
    h('h2', { style: { font: 'inherit', fontWeight: 600, fontSize: 15, margin: '12px 0 8px' } }, monthLabel(bucket.timeBucket, locale)),
    rows
      ? h('div', { style: { display: 'flex', flexDirection: 'column', gap: GAP } }, rows.map((r, ri) =>
          h('div', { key: ri, style: { display: 'flex', gap: GAP, height: r.height } }, r.items.map((it) =>
            h(Tile, { key: assets[it.index].id, asset: assets[it.index], width: it.width, height: r.height, root, thumbs, immich, onOpen })))))
      : h('div', { style: { height: guess, background: 'var(--color-muted)', borderRadius: 6, opacity: 0.4 } }));
}

function Tile({ asset, width, height, root, thumbs, immich, onOpen }) {
  const ref = useRef(null);
  const [url, setUrl] = useState(null);
  useEffect(() => {
    let live = true;
    const io = new IntersectionObserver((es) => {
      const e = es[0];
      if (e.isIntersecting) {
        thumbs.get(asset.id, async () => ({ bytes: await immich.thumbnail(asset.id), type: 'image/webp' }))
          .then((u) => { if (live) setUrl(u); }, () => {});
      } else if (!url) thumbs.cancel(asset.id);
    }, { root: root.current, rootMargin: '300px 0px' });
    io.observe(ref.current);
    return () => { live = false; io.disconnect(); };
  }, [asset.id]);
  return h('button', {
    ref, type: 'button', 'data-testid': 'photo-tile', 'data-loaded': url ? '1' : '0', onClick: () => onOpen(asset.id),
    'aria-label': asset.date || asset.id,
    style: { position: 'relative', width, height, flex: 'none', padding: 0, border: 0, borderRadius: 4, overflow: 'hidden', cursor: 'pointer', background: 'var(--color-muted)' },
  },
    url ? h('img', { src: url, alt: '', draggable: false, style: { width: '100%', height: '100%', objectFit: 'cover', display: 'block' } }) : null,
    !asset.isImage ? h('span', { style: { position: 'absolute', right: 6, top: 4, color: '#fff', fontSize: 12, textShadow: '0 1px 2px rgba(0,0,0,.7)' } }, '▶ ' + (asset.duration ? String(asset.duration).replace(/^0:0?|\.\d+$/g, '') : '')) : null);
}
