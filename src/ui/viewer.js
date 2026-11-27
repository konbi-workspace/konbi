// The viewer (SPEC F2): full screen over the app. A picture's "preview" size; a video
// under 25 MB (the proxy's buffered limit) as a blob. Arrows and swipe for previous /
// next; keys ←, →, Esc, F (favorite), I (info), Delete. Toolbar: favorite, info,
// add to album, share, download, archive, delete (or restore in the trash).

import { createElement as h, useEffect, useRef, useState } from 'react';
import { Text } from '@plugin-host/ui';
import { MAX_BUFFERED_BYTES } from '../lib/immich.js';
import { formatBytes } from '../lib/format.js';

const btn = { minWidth: 40, height: 40, padding: '0 10px', borderRadius: 20, border: 0, background: 'rgba(255,255,255,.12)', color: '#fff', fontSize: 15, cursor: 'pointer', font: 'inherit' };

export function Viewer({ api, immich, list, index, onIndex, onClose, actions }) {
  const t = api.i18n.t;
  const locale = api.i18n.getLocale?.() || undefined;
  const asset = list[index];
  const [media, setMedia] = useState(null);   // { url, video } | { error }
  const [info, setInfo] = useState(null);     // full AssetResponseDto
  const [panel, setPanel] = useState(false);
  const [fav, setFav] = useState(!!asset?.isFavorite);
  const touch = useRef(null);

  useEffect(() => {
    if (!asset) return undefined;
    let live = true, url = null;
    setMedia(null); setInfo(null); setFav(!!asset.isFavorite);
    (async () => {
      try {
        const details = await immich.asset(asset.id);
        if (!live) return;
        setInfo(details); setFav(!!details.isFavorite);
        if (!asset.isImage) {
          const size = Number(details?.exifInfo?.fileSizeInByte) || 0;
          if (size > MAX_BUFFERED_BYTES) { setMedia({ error: t('viewer.tooBig') }); return; }
          const bytes = await immich.video(asset.id);
          url = URL.createObjectURL(new Blob([bytes], { type: 'video/mp4' }));
          if (live) setMedia({ url, video: true, bytes: bytes.byteLength });
        } else {
          const bytes = await immich.thumbnail(asset.id, 'preview');
          url = URL.createObjectURL(new Blob([bytes], { type: 'image/jpeg' }));
          if (live) setMedia({ url });
        }
      } catch (err) { if (live) setMedia({ error: err.message }); }
    })();
    return () => { live = false; if (url) URL.revokeObjectURL(url); };
  }, [asset?.id]);

  const toggleFav = async () => {
    const next = !fav; setFav(next);
    try { await immich.update([asset.id], { isFavorite: next }); asset.isFavorite = next; actions?.changed?.(); }
    catch (err) { setFav(!next); api.toast.error(err.message); }
  };
  const run = (fn) => async () => { try { await fn(); } catch (err) { api.toast.error(err.message); } };
  const removeHere = async (fn) => {
    await fn();
    const rest = list.filter((a) => a.id !== asset.id);
    list.splice(0, list.length, ...rest);
    actions?.changed?.();
    if (!rest.length) onClose(); else onIndex(Math.min(index, rest.length - 1));
  };
  const trash = !!asset?.isTrashed;
  const del = run(() => removeHere(async () => { await immich.remove([asset.id]); api.toast.success(t('sel.deleted', { count: 1 })); }));
  const restore = run(() => removeHere(async () => { await immich.restore([asset.id]); api.toast.success(t('sel.restored', { count: 1 })); }));

  useEffect(() => {
    const onKey = (e) => {
      if (e.target?.tagName === 'INPUT' || e.target?.tagName === 'TEXTAREA') return;
      if (e.key === 'Escape') onClose();
      else if (e.key === 'ArrowLeft' && index > 0) onIndex(index - 1);
      else if (e.key === 'ArrowRight' && index < list.length - 1) onIndex(index + 1);
      else if (e.key === 'f' || e.key === 'F') void toggleFav();
      else if (e.key === 'i' || e.key === 'I') setPanel((p) => !p);
      else if (e.key === 'Delete' && !trash) void del();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [index, list.length, fav, trash]);

  if (!asset) return null;
  const nav = (label, side, to) => h('button', {
    type: 'button', 'aria-label': label, onClick: () => onIndex(to), disabled: to < 0 || to >= list.length,
    style: { position: 'absolute', [side]: 12, top: '50%', transform: 'translateY(-50%)', width: 44, height: 44, borderRadius: 22, border: 0,
      background: 'rgba(255,255,255,.15)', color: '#fff', fontSize: 22, cursor: 'pointer', opacity: to < 0 || to >= list.length ? 0.3 : 1, zIndex: 1 },
  }, side === 'left' ? '‹' : '›');
  const tool = (label, text, onClick, extra = {}) => h('button', { type: 'button', 'aria-label': label, title: label, onClick, style: btn, ...extra }, text);

  return h('div', {
    role: 'dialog', 'aria-modal': 'true', 'data-testid': 'photo-viewer',
    style: { position: 'fixed', inset: 0, zIndex: 50, background: '#0b0c0e', display: 'flex' },
    onTouchStart: (e) => { touch.current = e.touches[0]?.clientX ?? null; },
    onTouchEnd: (e) => {
      const x0 = touch.current; const x1 = e.changedTouches[0]?.clientX;
      if (x0 == null || x1 == null || Math.abs(x1 - x0) < 50) return;
      if (x1 < x0 && index < list.length - 1) onIndex(index + 1); else if (x1 > x0 && index > 0) onIndex(index - 1);
    },
  },
    h('div', { style: { position: 'relative', flex: 1, display: 'flex', alignItems: 'center', justifyContent: 'center', minWidth: 0 } },
      h('div', { style: { position: 'absolute', top: 12, left: 12, right: 12, display: 'flex', gap: 8, justifyContent: 'flex-end', zIndex: 2, flexWrap: 'wrap' } },
        tool(fav ? t('viewer.unfavorite') : t('viewer.favorite'), fav ? '♥' : '♡', toggleFav, { 'data-testid': 'viewer-favorite', 'aria-pressed': fav }),
        tool(t('viewer.info'), 'ⓘ', () => setPanel((p) => !p), { 'data-testid': 'viewer-info' }),
        actions?.addToAlbum && !trash ? tool(t('sel.addToAlbum'), '＋', () => actions.addToAlbum([asset.id])) : null,
        actions?.share && !trash ? tool(t('sel.share'), '🔗', () => actions.share([asset.id])) : null,
        actions?.attach && !trash ? tool(t('sel.attach'), '✉', () => actions.attach([asset.id])) : null,
        actions?.download ? tool(t('sel.download'), '⤓', () => actions.download([asset.id])) : null,
        actions?.addToDrive && !trash ? tool(t('sel.addToDrive'), '☁', () => actions.addToDrive([asset.id])) : null,
        trash ? tool(t('sel.restore'), '↺', restore, { 'data-testid': 'viewer-restore' }) : tool(t('sel.delete'), '🗑', del, { 'data-testid': 'viewer-delete' }),
        tool(t('viewer.close'), '×', onClose, { style: { ...btn, fontSize: 20 } })),
      nav(t('viewer.prev'), 'left', index - 1),
      nav(t('viewer.next'), 'right', index + 1),
      !media ? h(Text, { tone: 'muted' }, '…')
        : media.error ? h('div', { style: { color: '#eee', padding: 24, textAlign: 'center' } }, h('div', null, media.error),
            actions?.origin ? h('button', { type: 'button', onClick: () => void api.ui.openExternalUrl(`${actions.origin}/photos/${asset.id}`), style: { ...btn, marginTop: 14, padding: '0 16px' } }, t('viewer.openInImmich')) : null)
        : media.video ? h('video', { src: media.url, controls: true, autoPlay: true, 'data-testid': 'photo-video', 'data-bytes': media.bytes, style: { maxWidth: '92%', maxHeight: '84%' } })
        : h('img', { src: media.url, alt: info?.originalFileName || '', 'data-testid': 'photo-full', style: { maxWidth: '92%', maxHeight: '84%', objectFit: 'contain' } }),
      asset.date ? h('div', { style: { position: 'absolute', bottom: 14, left: 0, right: 0, textAlign: 'center', color: '#ccc', fontSize: 13 } },
        new Date(asset.date).toLocaleString(locale, { dateStyle: 'full', timeStyle: 'short' })) : null),
    panel ? h(InfoPanel, { api, immich, info, onChanged: actions?.changed }) : null);
}

function InfoPanel({ api, immich, info, onChanged }) {
  const t = api.i18n.t;
  const [desc, setDesc] = useState(info?.exifInfo?.description || '');
  useEffect(() => { setDesc(info?.exifInfo?.description || ''); }, [info?.id]);
  if (!info) return h('aside', { style: panelStyle }, '…');
  const e = info.exifInfo || {};
  const place = [e.city, e.state, e.country].filter(Boolean).join(', ');
  const camera = [e.make, e.model].filter(Boolean).join(' ');
  const row = (label, value) => (value ? h('div', { style: { marginBottom: 12 } }, h('div', { style: { fontSize: 12, color: '#999' } }, label), h('div', null, value)) : null);
  const saveDesc = async () => {
    if (desc === (e.description || '')) return;
    try { await immich.updateOne(info.id, { description: desc }); onChanged?.(); } catch (err) { api.toast.error(err.message); }
  };
  return h('aside', { style: panelStyle, 'data-testid': 'viewer-panel' },
    h('div', { style: { fontWeight: 600, marginBottom: 16 } }, t('viewer.info')),
    h('textarea', {
      value: desc, placeholder: t('info.addDescription'), rows: 2, onChange: (ev) => setDesc(ev.target.value), onBlur: saveDesc,
      style: { width: '100%', boxSizing: 'border-box', background: 'rgba(255,255,255,.08)', color: '#eee', border: '1px solid #444', borderRadius: 6, padding: 8, font: 'inherit', marginBottom: 16, resize: 'vertical' },
    }),
    row(t('info.date'), info.localDateTime ? new Date(info.localDateTime).toLocaleString(api.i18n.getLocale?.() || undefined, { dateStyle: 'long', timeStyle: 'short' }) : null),
    row(t('info.file'), [info.originalFileName, e.exifImageWidth && e.exifImageHeight ? `${e.exifImageWidth} × ${e.exifImageHeight}` : null, e.fileSizeInByte ? formatBytes(e.fileSizeInByte) : null].filter(Boolean).join(' · ')),
    row(t('info.camera'), [camera, e.lensModel, e.fNumber ? `ƒ/${e.fNumber}` : null, e.exposureTime ? `${e.exposureTime} s` : null, e.iso ? `ISO ${e.iso}` : null].filter(Boolean).join(' · ')),
    row(t('info.place'), place),
    row(t('info.people'), (info.people || []).filter((p) => p.name).map((p) => p.name).join(', ')));
}

const panelStyle = { width: 300, flex: 'none', background: '#16181c', color: '#ddd', padding: 16, overflowY: 'auto', fontSize: 14, borderInlineStart: '1px solid #2a2d33' };
