// A network folder's icon (F23), the same in the menu and in the lists, with a badge while
// the folder doesn't answer.

import { createElement as h } from 'react';
import { Icon } from '@plugin-host/ui';
import { NETWORK_COLOR } from '../lib/mounts.js';

export function NetworkIcon({ size, down = false, label }) {
  return h('span', { 'data-testid': 'network-icon', style: { display: 'inline-flex', flex: 'none', position: 'relative', color: NETWORK_COLOR } },
    h(Icon, { name: 'server', size }),
    down ? h('span', {
      role: 'img', 'aria-label': label, title: label, 'data-testid': 'network-offline',
      style: { position: 'absolute', insetInlineEnd: -4, bottom: -3, width: 11, height: 11, borderRadius: '50%', display: 'flex', alignItems: 'center', justifyContent: 'center', background: 'var(--color-destructive, #dc2626)', color: '#fff', fontSize: 9, fontWeight: 700, lineHeight: 1, boxShadow: '0 0 0 1px var(--color-background)' },
    }, '!') : null);
}
