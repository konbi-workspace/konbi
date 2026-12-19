// The viewer (SPEC F2): full screen over the app. A picture's "preview" size; a video
// under 25 MB (the proxy's buffered limit) as a blob. Arrows and swipe for previous /
// next; zoom (zoom.js); keys ←, →, Esc, + - 0, F (favorite), I (info), Delete. Toolbar: favorite, info,
// edit (F17), add to album, share, download, archive, delete (or restore in the trash).

import { createElement as h, useEffect, useRef, useState } from 'react';
import { Icon, Text, Spinner } from '@plugin-host/ui';
import { MAX_BUFFERED_BYTES } from '../lib/immich.js';
import { openRoute } from '../lib/routes.js';
import { formatBytes } from '../lib/format.js';
import { saveEdited } from '../lib/edited.js';
import { ZoomImage, zoomAt, NO_ZOOM } from './zoom.js';
import { PhotoEditor } from '../../shared/photo-editor/src/editor.js';
import { photoText } from '../../shared/photo-editor/src/locales.js';
import { canEditPhoto } from '../../shared/photo-editor/src/photo.js';

// The theme's own colours (the Aurora/Neon skins included), not fixed greys; the icons are the
// kit's (Tabler), like the rest of the app.
const btn = { minWidth: 40, height: 40, padding: '0 10px', borderRadius: 20, border: '1px solid var(--color-border)', display: 'inline-flex', alignItems: 'center', justifyContent: 'center', gap: 6,
  background: 'color-mix(in srgb, var(--color-card) 85%, transparent)', color: 'var(--color-foreground)', fontSize: 15, cursor: 'pointer', font: 'inherit' };
const icon = (name, color) => h('span', { style: { display: 'flex', color } }, h(Icon, { name, size: 'md' }));

export function Viewer({ api, immich, list, index, onIndex, onClose, actions }) {
  const t = api.i18n.t;
  const locale = api.i18n.getLocale?.() || undefined;
  const asset = list[index];
  const [media, setMedia] = useState(null);   // { url, video } | { error }
  const [info, setInfo] = useState(null);     // full AssetResponseDto
  const [panel, setPanel] = useState(false);
  const [fav, setFav] = useState(!!asset?.isFavorite);
  const [editing, setEditing] = useState(null);   // { details, bytes }: the photo editor
  const [fetching, setFetching] = useState(false);
  const shownId = useRef(null); shownId.current = asset?.id;
  const touch = useRef(null);
  const [view, setView] = useState(NO_ZOOM);
  const [sharp, setSharp] = useState(null);   // { id, url }: the original, once looked at closely
  const zoomed = view.scale > 1;
  const zoomBy = (k) => setView((v) => zoomAt(v, v.scale * k, 0, 0, { w: window.innerWidth, h: window.innerHeight }));
  useEffect(() => { setView(NO_ZOOM); }, [asset?.id]);
  // The preview is 1440 px wide: past that, fetch the original (if a browser can draw it).
  const wanted = view.scale > 1.5 && asset?.isImage && info?.id === asset.id && /\.(jpe?g|png|webp)$/i.test(info.originalFileName || '')
    && (Number(info.exifInfo?.fileSizeInByte) || 0) <= MAX_BUFFERED_BYTES ? asset.id : null;
  useEffect(() => {
    if (!wanted || sharp?.id === wanted) return undefined;
    let live = true;
    immich.original(wanted).then((bytes) => { if (live) setSharp({ id: wanted, url: URL.createObjectURL(new Blob([bytes])) }); }).catch(() => {});
    return () => { live = false; };
  }, [wanted]);
  useEffect(() => () => { if (sharp) URL.revokeObjectURL(sharp.url); }, [sharp]);

  useEffect(() => {
    if (!asset) return undefined;
    let live = true, url = null;
    setMedia(null); setInfo(null); setFav(!!asset.isFavorite); setEditing(null); setFetching(false);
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
  // The editor works on the original, which comes through the proxy whole.
  const editable = !!asset?.isImage && !trash && info?.id === asset.id && canEditPhoto(info.originalFileName);
  const edit = async () => {
    if (fetching) return;
    if ((Number(info.exifInfo?.fileSizeInByte) || 0) > MAX_BUFFERED_BYTES) { api.toast.error(t('photo.tooLarge')); return; }
    const details = info;
    setFetching(true);
    try {
      const bytes = await immich.original(details.id);
      if (shownId.current === details.id) setEditing({ details, bytes });
    } catch (err) { api.toast.error(err.message); }
    setFetching(false);
  };
  const keep = async (out) => {
    const saved = await saveEdited(immich, editing.details, out, { albumId: actions?.albumId });
    api.toast.success(t('photo.saved', { name: saved.name }));
    if (!saved.inAlbum) api.toast.error(t('photo.notInAlbum'));
    actions?.changed?.();
  };
  const del = run(() => removeHere(async () => { await immich.remove([asset.id]); api.toast.success(t('sel.deleted', { count: 1 })); }));
  const restore = run(() => removeHere(async () => { await immich.restore([asset.id]); api.toast.success(t('sel.restored', { count: 1 })); }));

  useEffect(() => {
    const onKey = (e) => {
      if (editing) return;                             // the editor has the keys
      if (e.target?.tagName === 'INPUT' || e.target?.tagName === 'TEXTAREA') return;
      if (e.key === 'Escape') onClose();
      // J and K go to the next and previous photo, vi style, as in Mail.
      else if ((e.key === 'ArrowLeft' || e.key === 'k') && index > 0) onIndex(index - 1);
      else if ((e.key === 'ArrowRight' || e.key === 'j') && index < list.length - 1) onIndex(index + 1);
      else if (e.key === '+' || e.key === '=') zoomBy(1.5);
      else if (e.key === '-') zoomBy(1 / 1.5);
      else if (e.key === '0') setView(NO_ZOOM);
      else if (e.key === 'f' || e.key === 'F') void toggleFav();
      else if (e.key === 'i' || e.key === 'I') setPanel((p) => !p);
      else if (e.key === 'Delete' && !trash) void del();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [index, list.length, fav, trash, editing]);

  if (!asset) return null;
  if (editing) {
    return h('div', { role: 'dialog', 'aria-modal': 'true', 'aria-label': photoText(api)('photo.edit'), 'data-testid': 'photo-editing',
      style: { position: 'fixed', inset: 0, zIndex: 50, background: 'var(--color-background)', color: 'var(--color-foreground)', display: 'flex', flexDirection: 'column' } },
      h('div', { style: { flex: 'none', padding: '10px 12px', overflow: 'hidden', whiteSpace: 'nowrap', textOverflow: 'ellipsis', fontWeight: 600 } }, editing.details.originalFileName),
      h(PhotoEditor, { api, name: editing.details.originalFileName, bytes: editing.bytes, onSave: keep, onClose: () => setEditing(null), closeOnEscape: true }));
  }
  const nav = (label, side, to) => h('button', {
    type: 'button', 'aria-label': label, onClick: () => onIndex(to), disabled: to < 0 || to >= list.length,
    style: { position: 'absolute', [side]: 12, top: '50%', transform: 'translateY(-50%)', width: 44, height: 44, borderRadius: 22, border: 0,
      background: 'color-mix(in srgb, var(--color-card) 85%, transparent)', border: '1px solid var(--color-border)', color: 'var(--color-foreground)', display: 'flex', alignItems: 'center', justifyContent: 'center', padding: 0, cursor: 'pointer', opacity: to < 0 || to >= list.length ? 0.3 : 1, zIndex: 1 },
  }, icon(side === 'left' ? 'chevron-left' : 'chevron-right'));
  const tool = (label, text, onClick, extra = {}) => h('button', { type: 'button', 'aria-label': label, title: label, onClick, style: btn, ...extra }, text);

  const memoTool = () => {
    const state = actions.memoState?.([asset.id]);
    const face = state === 'busy' ? h(Spinner, { size: 'sm' }) : state === 'done' ? icon('check', 'var(--color-success)') : icon('edit');
    return tool(t(state === 'busy' ? 'memo.publishing' : state === 'done' ? 'memo.done' : 'memo.publish'), face, () => actions.memo([asset.id]), { 'data-testid': 'viewer-memo', disabled: !!state });
  };

  return h('div', {
    role: 'dialog', 'aria-modal': 'true', 'data-testid': 'photo-viewer',
    style: { position: 'fixed', inset: 0, zIndex: 50, background: 'var(--color-background)', color: 'var(--color-foreground)', display: 'flex' },
    onTouchStart: (e) => { touch.current = zoomed || e.touches.length > 1 ? null : e.touches[0]?.clientX ?? null; },
    onTouchEnd: (e) => {
      const x0 = touch.current; const x1 = e.changedTouches[0]?.clientX;
      if (x0 == null || x1 == null || Math.abs(x1 - x0) < 50) return;
      if (x1 < x0 && index < list.length - 1) onIndex(index + 1); else if (x1 > x0 && index > 0) onIndex(index - 1);
    },
  },
    h('div', { style: { position: 'relative', flex: 1, display: 'flex', alignItems: 'center', justifyContent: 'center', minWidth: 0 } },
      h('div', { style: { position: 'absolute', top: 12, left: 12, right: 12, display: 'flex', gap: 8, justifyContent: 'flex-end', zIndex: 2, flexWrap: 'wrap' } },
        tool(fav ? t('viewer.unfavorite') : t('viewer.favorite'), icon('heart', fav ? 'var(--color-destructive)' : undefined), toggleFav, { 'data-testid': 'viewer-favorite', 'aria-pressed': fav }),
        media?.url && !media.video ? tool(t(zoomed ? 'viewer.zoomOut' : 'viewer.zoomIn'), icon(zoomed ? 'zoom-out' : 'zoom-in'), () => (zoomed ? setView(NO_ZOOM) : zoomBy(2.5)), { 'data-testid': 'viewer-zoom' }) : null,
        tool(t('viewer.info'), icon('info-circle'), () => setPanel((p) => !p), { 'data-testid': 'viewer-info' }),
        editable ? tool(photoText(api)('photo.edit'), icon(fetching ? 'loader-2' : 'adjustments-horizontal'), () => void edit(), { 'data-testid': 'viewer-edit', disabled: fetching }) : null,
        actions?.addToAlbum && !trash ? tool(t('sel.addToAlbum'), icon('plus'), () => actions.addToAlbum([asset.id])) : null,
        actions?.tag && !trash ? tool(t('sel.tag'), icon('tag'), () => actions.tag([asset.id])) : null,
        actions?.share && !trash ? tool(t('sel.share'), icon('link'), () => actions.share([asset.id])) : null,
        actions?.attach && !trash ? tool(t('sel.attach'), icon('mail'), () => actions.attach([asset.id])) : null,
        actions?.download ? tool(t('sel.download'), icon('download'), () => actions.download([asset.id])) : null,
        actions?.memo && !trash ? memoTool() : null,
        trash ? tool(t('sel.restore'), icon('arrow-back-up'), restore, { 'data-testid': 'viewer-restore' }) : tool(t('sel.delete'), icon('trash'), del, { 'data-testid': 'viewer-delete' }),
        tool(t('viewer.close'), icon('x'), onClose)),
      nav(t('viewer.prev'), 'left', index - 1),
      nav(t('viewer.next'), 'right', index + 1),
      !media ? h(Text, { tone: 'muted' }, '…')
        : media.error ? h('div', { style: { color: 'var(--color-foreground)', padding: 24, textAlign: 'center' } }, h('div', null, media.error),
            actions?.origin ? h('button', { type: 'button', onClick: () => void api.ui.openExternalUrl(`${actions.origin}/photos/${asset.id}`), style: { ...btn, marginTop: 14, padding: '0 16px' } }, t('viewer.openInImmich')) : null)
        : media.video ? h('video', { src: media.url, controls: true, autoPlay: true, 'data-testid': 'photo-video', 'data-bytes': media.bytes, style: { maxWidth: '92%', maxHeight: '84%' } })
        : h(ZoomImage, { key: asset.id, src: sharp?.id === asset.id ? sharp.url : media.url, alt: info?.originalFileName || '', view, onView: setView }),
      asset.date ? h('div', { style: { position: 'absolute', bottom: 14, left: 0, right: 0, textAlign: 'center', color: 'var(--color-muted-foreground)', fontSize: 13 } },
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
  const row = (label, value) => (value ? h('div', { style: { marginBottom: 12 } }, h('div', { style: { fontSize: 12, color: 'var(--color-muted-foreground)' } }, label), h('div', null, value)) : null);
  const saveDesc = async () => {
    if (desc === (e.description || '')) return;
    try { await immich.updateOne(info.id, { description: desc }); onChanged?.(); } catch (err) { api.toast.error(err.message); }
  };
  return h('aside', { style: panelStyle, 'data-testid': 'viewer-panel' },
    h('div', { style: { fontWeight: 600, marginBottom: 16 } }, t('viewer.info')),
    h('textarea', {
      value: desc, placeholder: t('info.addDescription'), rows: 2, onChange: (ev) => setDesc(ev.target.value), onBlur: saveDesc,
      style: { width: '100%', boxSizing: 'border-box', background: 'var(--color-background)', color: 'var(--color-foreground)', border: '1px solid var(--color-border)', borderRadius: 6, padding: 8, font: 'inherit', marginBottom: 16, resize: 'vertical' },
    }),
    row(t('info.date'), info.localDateTime ? new Date(info.localDateTime).toLocaleString(api.i18n.getLocale?.() || undefined, { dateStyle: 'long', timeStyle: 'short' }) : null),
    row(t('info.file'), [info.originalFileName, e.exifImageWidth && e.exifImageHeight ? `${e.exifImageWidth} × ${e.exifImageHeight}` : null, e.fileSizeInByte ? formatBytes(e.fileSizeInByte) : null].filter(Boolean).join(' · ')),
    row(t('info.camera'), [camera, e.lensModel, e.fNumber ? `ƒ/${e.fNumber}` : null, e.exposureTime ? `${e.exposureTime} s` : null, e.iso ? `ISO ${e.iso}` : null].filter(Boolean).join(' · ')),
    row(t('info.place'), place),
    info.people?.length ? row(t('info.people'), info.people.map((x, i) => [i ? ', ' : null, h('button', { key: x.id, type: 'button', onClick: () => void openRoute(api, 'person', x.id), style: { border: 0, background: 'none', padding: 0, font: 'inherit', color: 'var(--color-primary)', cursor: 'pointer' } }, x.name || t('people.unnamed'))])) : null);
}

const panelStyle = { width: 300, flex: 'none', background: 'var(--color-card)', color: 'var(--color-card-foreground, var(--color-foreground))', padding: 16, overflowY: 'auto', fontSize: 14, borderInlineStart: '1px solid var(--color-border)' };
