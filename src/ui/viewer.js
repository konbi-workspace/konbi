// The viewer (POC): full screen over the app; the "preview" size of a picture, or a
// video under 25 MB (the proxy's buffered limit) as a blob. Arrows and Esc.

import { createElement as h, useEffect, useState } from 'react';
import { Text } from '@plugin-host/ui';

const MAX_VIDEO = 25 * 1024 * 1024;

export function Viewer({ api, immich, list, index, onIndex, onClose }) {
  const t = api.i18n.t;
  const asset = list[index];
  const [media, setMedia] = useState(null);   // { url, video } | { error }
  useEffect(() => {
    let live = true, url = null;
    setMedia(null);
    (async () => {
      try {
        if (!asset.isImage) {
          const info = await immich.asset(asset.id);
          const size = Number(info?.exifInfo?.fileSizeInByte) || 0;
          if (size > MAX_VIDEO) { if (live) setMedia({ error: t('viewer.tooBig') }); return; }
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
  }, [asset.id]);
  useEffect(() => {
    const onKey = (e) => {
      if (e.key === 'Escape') onClose();
      else if (e.key === 'ArrowLeft' && index > 0) onIndex(index - 1);
      else if (e.key === 'ArrowRight' && index < list.length - 1) onIndex(index + 1);
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [index, list.length]);

  const nav = (label, side, to) => h('button', {
    type: 'button', 'aria-label': label, onClick: () => onIndex(to), disabled: to < 0 || to >= list.length,
    style: { position: 'absolute', [side]: 12, top: '50%', transform: 'translateY(-50%)', width: 44, height: 44, borderRadius: 22, border: 0,
      background: 'rgba(255,255,255,.15)', color: '#fff', fontSize: 22, cursor: 'pointer', opacity: to < 0 || to >= list.length ? 0.3 : 1 },
  }, side === 'left' ? '‹' : '›');
  return h('div', { role: 'dialog', 'aria-modal': 'true', 'data-testid': 'photo-viewer', style: { position: 'fixed', inset: 0, zIndex: 50, background: 'rgba(0,0,0,.92)', display: 'flex', alignItems: 'center', justifyContent: 'center' } },
    h('button', { type: 'button', 'aria-label': t('viewer.close'), onClick: onClose, style: { position: 'absolute', top: 12, right: 12, width: 40, height: 40, borderRadius: 20, border: 0, background: 'rgba(255,255,255,.15)', color: '#fff', fontSize: 20, cursor: 'pointer', zIndex: 1 } }, '×'),
    nav(t('viewer.prev'), 'left', index - 1),
    nav(t('viewer.next'), 'right', index + 1),
    !media ? h(Text, { tone: 'muted' }, '…')
      : media.error ? h('div', { style: { color: '#eee', padding: 24 } }, media.error)
      : media.video ? h('video', { src: media.url, controls: true, autoPlay: true, 'data-testid': 'photo-video', 'data-bytes': media.bytes, style: { maxWidth: '92%', maxHeight: '88%' } })
      : h('img', { src: media.url, alt: '', 'data-testid': 'photo-full', style: { maxWidth: '92%', maxHeight: '88%', objectFit: 'contain' } }),
    asset.date ? h('div', { style: { position: 'absolute', bottom: 14, left: 0, right: 0, textAlign: 'center', color: '#ccc', fontSize: 13 } },
      new Date(asset.date).toLocaleString(api.i18n.getLocale?.() || undefined, { dateStyle: 'full', timeStyle: 'short' })) : null);
}
