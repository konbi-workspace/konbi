// A message's pictures and videos, large: the look of Bulwark's file preview (a dim
// backdrop, the name above, the arrows, Escape), within the app's page.
import { createElement as h, useEffect, useRef } from 'react';
import { Loading, ToolbarButton } from '@plugin-host/ui';
import { kindOf } from '../lib/files.js';
import { useAsset } from './attachments.js';
import { line, mix, muted } from './parts.js';
import { Video } from './video.js';
import { tr } from '../lib/i18n.js';

const clip = { overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' };

function Large({ file, services, roomId }) {
  const { src, failed } = useAsset(services, roomId, file, 'original');
  if (failed) return h('p', { role: 'alert', style: { color: '#fff', fontSize: 14 } }, tr('The picture couldn’t be read.'));
  return src ? h('img', { src, alt: file.description || file.filename, style: { maxWidth: '100%', maxHeight: '100%', objectFit: 'contain' } })
    : h('div', { style: { color: '#fff' } }, h(Loading, { label: tr('Loading the picture') }));
}

/** `files`: the pictures and videos; `at`: the one shown; `onGo(file)`. */
export function Viewer({ files, at, services, roomId, onGo, onClose, onDownload, onRemove }) {
  const box = useRef(null);
  const index = Math.max(0, files.findIndex((f) => f.id === at));
  const file = files[index];
  const previous = files[index - 1];
  const next = files[index + 1];
  useEffect(() => {
    const before = document.activeElement;
    box.current?.focus({ preventScroll: true });
    return () => before?.focus?.({ preventScroll: true });
  }, []);
  useEffect(() => {
    const keys = (e) => {
      if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); onClose(); return; }
      // A video's own keys come first.
      if (e.target?.tagName === 'VIDEO') return;
      const to = e.key === 'ArrowLeft' ? previous : e.key === 'ArrowRight' ? next : null;
      if (to) { e.preventDefault(); onGo(to); }
    };
    document.addEventListener('keydown', keys, true);
    return () => document.removeEventListener('keydown', keys, true);
  }, [onClose, onGo, previous, next]);
  if (!file) return null;
  const button = (icon, label, onClick, disabled) => h(ToolbarButton, { key: label, icon, label, compact: true, disabled, onClick });
  return h('div', { ref: box, role: 'dialog', 'aria-modal': true, 'aria-label': file.filename, tabIndex: -1,
    style: { position: 'fixed', inset: 0, zIndex: 30, display: 'flex', flexDirection: 'column', background: 'rgb(0 0 0 / 0.82)', outline: 'none' } },
  h('div', { style: { display: 'flex', alignItems: 'center', gap: 4, padding: '8px 8px 8px 16px', background: mix('--color-background', 92), color: 'var(--color-foreground)', borderBottom: line } },
    h('div', { style: { flex: 1, minWidth: 0 } },
      h('h3', { title: file.filename, style: { ...clip, margin: 0, fontSize: 14, fontWeight: 500 } }, file.filename),
      file.description ? h('div', { title: file.description, style: { ...clip, fontSize: 12, color: muted } }, file.description) : null),
    files.length > 1 ? [button('chevron-left', tr('Previous file'), () => previous && onGo(previous), !previous), button('chevron-right', tr('Next file'), () => next && onGo(next), !next)] : null,
    button('download', tr('Download'), () => onDownload(file)),
    onRemove ? button('trash', tr('Remove file'), () => onRemove(file)) : null,
    button('x', tr('Close'), onClose)),
  h('div', { onClick: (e) => { if (e.target === e.currentTarget) onClose(); }, style: { flex: 1, minHeight: 0, display: 'flex', alignItems: 'center', justifyContent: 'center', padding: 16 } },
    kindOf(file) === 'video' ? h(Video, { key: file.id, file, services, roomId, onDownload: () => onDownload(file), style: { width: '100%', maxWidth: 960, height: '100%' } })
      : h(Large, { key: file.id, file, services, roomId })));
}
