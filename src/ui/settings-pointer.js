// The webmail's Settings → Chat: the way to Chat's settings, which live in Chat, where
// they take effect at once.
import { createElement as h } from 'react';
import { Button, Section } from '@plugin-host/ui';
import { getApi } from '../lib/host.js';

export function SettingsPointer() {
  return h(Section, { title: 'Chat', description: 'Your profile, notifications, writing and time settings are in Chat.' },
    h('div', null, h(Button, { variant: 'secondary', onClick: () => void getApi().ui.openPage('chat', 'settings') }, 'Open Chat settings')));
}
