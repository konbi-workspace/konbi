// The column beside a conversation (SPEC 7.1), like a thread's: on a phone it takes the
// conversation's place.
import { ShellBar } from '../lib/shell-header.js';
import { createElement as h } from 'react';
import { ToolbarButton } from '@plugin-host/ui';
import { header } from './menu.js';
import { line } from './parts.js';
import { tr } from '../lib/i18n.js';

export function Panel({ title, narrow, onClose, onBack, actions, toolbar, children }) {
  return h('aside', { 'aria-label': title, style: { width: narrow ? '100%' : 360, flex: narrow ? 1 : '0 0 360px', display: 'flex', flexDirection: 'column', borderInlineStart: narrow ? 0 : line, minWidth: 0, minHeight: 0 } },
    h(ShellBar, { on: narrow, title, lead: 'back', onBack: onBack ?? onClose, actions, bar: 'div', barProps: { style: header } },
      onBack || narrow ? h(ToolbarButton, { icon: 'arrow-left', label: tr('Back'), compact: true, onClick: onBack ?? onClose }) : null,
      h('span', { style: { flex: 1, minWidth: 0, fontWeight: 600, fontSize: 15, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' } }, title),
      actions,
      narrow ? null : h(ToolbarButton, { icon: 'x', label: tr('Close'), compact: true, onClick: onClose })),
    toolbar,
    h('div', { style: { flex: 1, minHeight: 0, overflowY: 'auto' } }, children));
}
