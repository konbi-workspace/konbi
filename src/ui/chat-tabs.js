// Chat's two lists: the conversations and the meetings.
import { createElement as h } from 'react';
import { Icon } from '@plugin-host/ui';
import { getApi } from '../lib/host.js';
import { mix, muted, plainButton } from './parts.js';
import { tr } from '../lib/i18n.js';

/** `on`: 'chats' or 'meetings'. */
export function ChatTabs({ on }) {
  const tab = (id, label, to, icon) => h('button', { type: 'button', role: 'tab', 'aria-selected': on === id, onClick: () => { if (on !== id) void getApi().ui.openPage('chat', to); },
    style: { ...plainButton, padding: '5px 12px', borderRadius: 16, fontSize: 15, fontWeight: on === id ? 700 : 500, background: on === id ? mix('--color-muted', 100) : 'transparent', color: on === id ? 'var(--color-foreground)' : muted, display: 'inline-flex', alignItems: 'center', gap: 6 } }, icon ? h(Icon, { name: icon, size: 'sm' }) : null, label);
  return h('div', { role: 'tablist', 'aria-label': 'Chat', style: { display: 'flex', gap: 4, flex: 1, minWidth: 0 } },
    tab('chats', tr('Chats'), ''), tab('meetings', tr('Calls'), 'meetings', 'phone'));
}
