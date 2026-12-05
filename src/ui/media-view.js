// Sound and video in Drive's preview (SPEC F29): the browser's own player on the file's
// bytes. Nothing starts by itself.

import { createElement as h } from 'react';
import { FileIcon } from '@plugin-host/ui';

export function MediaView({ kind, url, name, onFail }) {
  // The frame can't download by itself (the file's actions can), and offers full screen
  // only where the webmail lets it.
  const controlsList = typeof document !== 'undefined' && document.fullscreenEnabled ? 'nodownload' : 'nodownload nofullscreen';
  const player = { src: url, controls: true, controlsList, preload: 'metadata', 'aria-label': name, 'data-testid': `drive-${kind}`, onError: onFail };
  if (kind === 'video') {
    return h('div', { style: { flex: 1, minHeight: 0, display: 'flex', alignItems: 'center', justifyContent: 'center', background: '#000' } },
      h('video', { ...player, playsInline: true, style: { width: '100%', height: '100%', minHeight: 0, objectFit: 'contain' } }));
  }
  return h('div', { style: { flex: 1, display: 'flex', flexDirection: 'column', alignItems: 'center', justifyContent: 'center', gap: 16, padding: 24, textAlign: 'center' } },
    h(FileIcon, { name, size: 'lg' }),
    h('div', { style: { overflowWrap: 'anywhere', maxWidth: 520 } }, name),
    h('audio', { ...player, style: { width: '100%', maxWidth: 520 } }));
}
