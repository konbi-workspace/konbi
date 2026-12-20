// Backups for Bulwark (konbi): each person's data to a server of their own choice, kept by
// Zerobyte, served by the stack's backup-service. One's own in the webmail's Settings; the whole
// server's in Home > Administration, for administrators (lip, 2026-12-19).
// See SPEC.md.
import { createElement as h } from 'react';
import { setApi } from './lib/host.js';
import { useShellEvents } from './lib/shell-header.js';
import { backupsClient } from './lib/backups.js';
import { BackupsPage } from './ui/backups-page.js';
import { withCredits } from './ui/credits.js';

export async function activate(api) {
  setApi(api);
  try {
    // Answered for administrators only, and without waking Zerobyte.
    await backupsClient(api, 'server').sshKey();
    await api.ui.setPages([{ id: 'server', title: api.i18n.t('tile.server'), icon: 'database', admin: true }]);
  } catch { /* not an administrator: no tile */ }
}

const Server = withCredits((props) => h(BackupsPage, { ...props, server: true }));

function ServerPage({ menuTick, headerPress }) {
  useShellEvents(headerPress, menuTick);       // the presses on the phone's header
  return h('div', { style: { height: '100%', overflowY: 'auto', paddingBottom: 24, background: 'var(--color-background)', color: 'var(--color-foreground)' } }, h(Server));
}

export const slots = {
  'settings-page': { component: withCredits(BackupsPage) },
  // No check here: a page's frame never runs activate(), and the service checks every call.
  'app-page': { component: ServerPage, fill: true },
};
