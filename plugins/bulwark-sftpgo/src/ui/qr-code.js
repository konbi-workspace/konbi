// A QR code as an SVG, for the server's Syncthing ID (Sync page): scan it in Syncthing's
// "Add device" on a phone. Black on white whatever the theme: scanners need that.

import { createElement as h, useMemo } from 'react';
import qrcode from 'qrcode-generator';

/** The dark modules of `text`'s QR code, as rows of booleans. */
export function qrModules(text) {
  const qr = qrcode(0, 'M');             // 0: the smallest version that fits
  qr.addData(String(text));
  qr.make();
  const n = qr.getModuleCount();
  return Array.from({ length: n }, (_, y) => Array.from({ length: n }, (_, x) => qr.isDark(y, x)));
}

export function QrCode({ text, label, size = 192 }) {
  const rows = useMemo(() => (text ? qrModules(text) : null), [text]);
  if (!rows) return null;
  const quiet = 4;                       // the blank border a scanner expects
  const n = rows.length;
  const path = rows.map((row, y) => row.map((dark, x) => (dark ? `M${x + quiet} ${y + quiet}h1v1h-1z` : '')).join('')).join('');
  return h('svg', {
    role: 'img', 'aria-label': label, 'data-testid': 'sync-qr', width: size, height: size, viewBox: `0 0 ${n + quiet * 2} ${n + quiet * 2}`,
    shapeRendering: 'crispEdges', style: { background: '#fff', borderRadius: 8, maxWidth: '100%', height: 'auto' },
  }, h('path', { d: path, fill: '#000' }));
}
