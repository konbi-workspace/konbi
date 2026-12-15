// Photo grids: justified rows of thumbnails, loaded only when visible.
// - TimelineGrid: Immich's timeline (month buckets) for a view: photos, favorites,
//   archive, trash or an album. A month loads when it nears the screen.
// - ListGrid: a flat list of assets (a place).
// Both select: click the round check (or anywhere once something is selected),
// shift-click for a range; otherwise a click opens the viewer.

import { createElement as h, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Alert, Button, Loading, Text } from '@plugin-host/ui';
import { dragged, PHOTOS } from '../lib/drag.js';
import { bucketAssets } from '../lib/immich.js';
import { videoLength } from '../lib/format.js';
import { justify, monthLabel } from '../lib/layout.js';
import { selectRange, toggle } from '../lib/selection.js';

export const GAP = 4;
export const TARGET = 180;

/** The width a grid lays out in: the scroll box minus its padding. */
export function useWidth(ref, ready = true) {
  const [width, setWidth] = useState(0);
  useEffect(() => {
    const el = ref.current;
    if (!el) return undefined;
    const ro = new ResizeObserver(() => setWidth(el.clientWidth - 32));
    ro.observe(el); setWidth(el.clientWidth - 32);
    return () => ro.disconnect();
  }, [ready]);
  return width;
}

/** Selection state shared by a grid and its toolbar. */
export function useSelection() {
  const [selected, setSelected] = useState(() => new Set());
  const last = useRef(null);
  const click = useCallback((id, order, shift) => {
    setSelected((s) => (shift && last.current ? selectRange(s, order, last.current, id) : toggle(s, id)));
    last.current = id;
  }, []);
  const clear = useCallback(() => { setSelected(new Set()); last.current = null; }, []);
  const setAll = useCallback((ids) => setSelected(new Set(ids)), []);
  return { selected, click, clear, setAll };
}

export function TimelineGrid({ api, immich, thumbs, opts, selection, onOpen, onLoaded, onError, reload = 0, emptyText, room = 0 }) {
  const t = api.i18n.t;
  const locale = api.i18n.getLocale?.();
  const [buckets, setBuckets] = useState(null);
  const [error, setError] = useState(null);
  const [months, setMonths] = useState({});
  const scrollRef = useRef(null);
  const loading = useRef(new Set());
  const key = JSON.stringify(opts);
  const width = useWidth(scrollRef, buckets !== null);

  const load = useCallback(async () => {
    setError(null);
    try {
      const b = await immich.buckets(opts);
      loading.current = new Set();
      setMonths({}); setBuckets(b);
    } catch (err) { if (!onError?.(err)) setError(err); }
  }, [immich, key]);
  useEffect(() => { setBuckets(null); void load(); }, [load]);
  useEffect(() => { if (reload) void load(); }, [reload]);

  const loadMonth = useCallback(async (tb) => {
    if (loading.current.has(tb)) return;
    loading.current.add(tb);
    try {
      const assets = bucketAssets(await immich.bucket(tb, opts));
      setMonths((m) => ({ ...m, [tb]: assets }));
    } catch (err) { loading.current.delete(tb); if (!onError?.(err)) setError(err); }
  }, [immich, key]);

  const all = useMemo(() => (buckets || []).flatMap((b) => months[b.timeBucket] || []), [buckets, months]);
  const order = useMemo(() => all.map((a) => a.id), [all]);
  const total = (buckets || []).reduce((a, b) => a + b.count, 0);
  useEffect(() => { if (buckets) onLoaded?.({ total, items: all }); }, [buckets, all]);

  if (error) return h('div', { style: { padding: 16 } }, h(Alert, { tone: 'danger' }, t('app.error', { message: error.message })), h(Button, { onClick: () => void load() }, t('app.retry')));
  if (buckets === null) return h('div', { style: { padding: 16 } }, h(Loading, { label: t('app.loading') }));
  return h('div', { ref: scrollRef, 'data-testid': 'photos-scroll', style: { flex: 1, overflowY: 'auto', overflowX: 'hidden', padding: `8px 16px ${24 + room}px`, minHeight: 0 } },
    total === 0 ? h('div', { style: { padding: '48px 0', textAlign: 'center' } }, h(Text, { tone: 'muted' }, emptyText || t('app.empty'))) : null,
    width > 0 ? buckets.map((b) => h(Month, {
      key: b.timeBucket, bucket: b, assets: months[b.timeBucket], width, locale, root: scrollRef, thumbs, immich, selection,
      onNear: () => void loadMonth(b.timeBucket),
      onOpen: (id) => onOpen(all, Math.max(0, all.findIndex((a) => a.id === id))),
      order,
    })) : null);
}

export function ListGrid({ api, immich, thumbs, items, selection, onOpen, emptyText, room = 0 }) {
  const t = api.i18n.t;
  const scrollRef = useRef(null);
  const width = useWidth(scrollRef);
  const order = useMemo(() => items.map((a) => a.id), [items]);
  const rows = useMemo(() => (width > 0 ? justify(items.map((a) => a.ratio), width, { target: TARGET, gap: GAP }) : []), [items, width]);
  return h('div', { ref: scrollRef, 'data-testid': 'photos-scroll', style: { flex: 1, overflowY: 'auto', overflowX: 'hidden', padding: `8px 16px ${24 + room}px`, minHeight: 0 } },
    items.length === 0 ? h('div', { style: { padding: '48px 0', textAlign: 'center' } }, h(Text, { tone: 'muted' }, emptyText || t('app.empty'))) : null,
    h(Rows, { rows, assets: items, root: scrollRef, thumbs, immich, selection, order, onOpen: (id) => onOpen(items, Math.max(0, items.findIndex((a) => a.id === id))) }));
}

function Rows({ rows, assets, root, thumbs, immich, selection, order, onOpen }) {
  return h('div', { style: { display: 'flex', flexDirection: 'column', gap: GAP } }, rows.map((r, ri) =>
    h('div', { key: ri, style: { display: 'flex', gap: GAP, height: r.height } }, r.items.map((it) =>
      h(Tile, { key: assets[it.index].id, asset: assets[it.index], width: it.width, height: r.height, root, thumbs, immich, selection, order, onOpen })))));
}

/** One month: a placeholder of about the right height until its assets are loaded. */
function Month({ bucket, assets, width, locale, root, thumbs, immich, selection, order, onNear, onOpen }) {
  const ref = useRef(null);
  useEffect(() => {
    if (assets) return undefined;
    const io = new IntersectionObserver((es) => { if (es.some((e) => e.isIntersecting)) onNear(); }, { root: root.current, rootMargin: '1200px 0px' });
    io.observe(ref.current);
    return () => io.disconnect();
  }, [!!assets]);
  const rows = useMemo(() => assets ? justify(assets.map((a) => a.ratio), width, { target: TARGET, gap: GAP }) : null, [assets, width]);
  const guess = Math.ceil(bucket.count / Math.max(1, Math.floor(width / (TARGET * 1.3)))) * (TARGET + GAP);
  const allIn = assets && selection && assets.length > 0 && assets.every((a) => selection.selected.has(a.id));
  return h('section', { ref, style: { marginBottom: 20 } },
    h('div', { style: { display: 'flex', alignItems: 'center', gap: 8, margin: '12px 0 8px' } },
      h('h2', { style: { font: 'inherit', fontWeight: 600, fontSize: 15, margin: 0 } }, monthLabel(bucket.timeBucket, locale)),
      selection && assets ? h('button', {
        type: 'button', 'aria-label': 'Select month', 'data-testid': 'month-select',
        onClick: () => selection.setAll(allIn ? [...selection.selected].filter((id) => !assets.some((a) => a.id === id)) : [...new Set([...selection.selected, ...assets.map((a) => a.id)])]),
        style: check(allIn, true),
      }, allIn ? '✓' : '') : null),
    rows
      ? h(Rows, { rows, assets, root, thumbs, immich, selection, order, onOpen })
      : h('div', { style: { height: guess, background: 'var(--color-muted)', borderRadius: 6, opacity: 0.4 } }));
}

const check = (on, visible) => ({
  width: 22, height: 22, borderRadius: 11, border: on ? '0' : '2px solid rgba(255,255,255,.95)', boxSizing: 'border-box',
  background: on ? 'var(--color-primary)' : 'rgba(0,0,0,.25)', color: 'var(--color-primary-foreground, #fff)', fontSize: 13, lineHeight: '22px',
  textAlign: 'center', cursor: 'pointer', padding: 0, opacity: visible ? 1 : 0, transition: 'opacity .1s', flex: 'none',
});

export function Tile({ asset, width, height, root, thumbs, immich, selection, order, onOpen }) {
  const ref = useRef(null);
  const [url, setUrl] = useState(null);
  const [hover, setHover] = useState(false);
  useEffect(() => {
    let live = true;
    const io = new IntersectionObserver((es) => {
      const e = es[0];
      if (e.isIntersecting) {
        thumbs.get(asset.id, async () => ({ bytes: await immich.thumbnail(asset.id), type: 'image/webp' }))
          .then((u) => { if (live) setUrl(u); }, () => {});
      } else thumbs.cancel(asset.id);
    }, { root: root.current, rootMargin: '300px 0px' });
    io.observe(ref.current);
    return () => { live = false; io.disconnect(); };
  }, [asset.id]);
  const selected = !!selection?.selected.has(asset.id);
  const selecting = !!selection && selection.selected.size > 0;
  const click = (e) => {
    if (selection && (selecting || e.shiftKey || e.ctrlKey || e.metaKey)) selection.click(asset.id, order, e.shiftKey);
    else onOpen(asset.id);
  };
  return h('div', {
    ref, 'data-testid': 'photo-tile', 'data-loaded': url ? '1' : '0', 'data-id': asset.id, 'data-selected': selected ? '1' : '0',
    onMouseEnter: () => setHover(true), onMouseLeave: () => setHover(false),
    // Dragged onto a tag of the menu; a selected one takes the selection along.
    draggable: true,
    onDragStart: (e) => { e.dataTransfer.setData(PHOTOS, JSON.stringify(dragged(asset.id, selection?.selected))); e.dataTransfer.effectAllowed = 'copy'; },
    style: { position: 'relative', width, height, flex: 'none', borderRadius: 4, overflow: 'hidden', background: 'var(--color-muted)' },
  },
    h('div', {
      role: 'button', tabIndex: 0, onClick: click, 'aria-label': asset.date || asset.id, 'aria-pressed': selection ? selected : undefined,
      onKeyDown: (e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); click(e); } },
      style: { width: '100%', height: '100%', padding: 0, border: 0, cursor: 'pointer', background: 'none', display: 'block' },
    },
      url ? h('img', { src: url, alt: '', draggable: false, style: { width: '100%', height: '100%', objectFit: 'cover', display: 'block', transform: selected ? 'scale(.9)' : 'none', borderRadius: selected ? 6 : 0, transition: 'transform .1s' } }) : null),
    selection ? h('button', {
      type: 'button', 'data-testid': 'tile-check', 'aria-label': 'Select',
      onClick: (e) => { e.stopPropagation(); selection.click(asset.id, order, e.shiftKey); },
      style: { ...check(selected, hover || selecting || selected), position: 'absolute', left: 6, top: 6 },
    }, selected ? '✓' : '') : null,
    asset.isFavorite ? h('span', { style: { position: 'absolute', left: 8, bottom: 4, color: '#fff', fontSize: 14, textShadow: '0 1px 2px rgba(0,0,0,.7)', pointerEvents: 'none' } }, '♥') : null,
    !asset.isImage ? h('span', { style: { position: 'absolute', right: 6, top: 4, color: '#fff', fontSize: 12, textShadow: '0 1px 2px rgba(0,0,0,.7)', pointerEvents: 'none' } }, '▶ ' + videoLength(asset.duration)) : null);
}
