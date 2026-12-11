// Chat's two lists: the conversations and the meetings.
import { createElement as h } from 'react';
import { getApi } from '../lib/host.js';
import { mix, muted, plainButton } from './parts.js';
import { tr } from '../lib/i18n.js';

/** `on`: 'chats' or 'meetings'. */
export function ChatTabs({ on }) {
  const tab = (id, label, to) => h('button', { type: 'button', role: 'tab', 'aria-selected': on === id, onClick: () => { if (on !== id) void getApi().ui.openPage('chat', to); },
    style: { ...plainButton, padding: '5px 12px', borderRadius: 16, fontSize: 15, fontWeight: on === id ? 700 : 500, background: on === id ? mix('--color-muted', 100) : 'transparent', color: on === id ? 'var(--color-foreground)' : muted } }, label);
  return h('div', { role: 'tablist', 'aria-label': 'Chat', style: { display: 'flex', gap: 4, flex: 1, minWidth: 0 } },
    tab('chats', tr('Chats'), ''), tab('meetings', tr('Meetings'), 'meetings'));
}
