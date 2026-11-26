// F8: the plugin's command palette entries.

import { storedAccount } from './connection.js';

/** F8: palette entries; "Connect" only while not connected. Called again when the connection changes. */
export async function refreshCommands(api) {
  const t = api.i18n.t;
  const account = await storedAccount(api);
  const commands = [
    { id: 'open-files', label: t('commands.files'), icon: 'cloud' },
    { id: 'open-shares', label: t('commands.shares'), icon: 'link' },
  ];
  if (!account?.connected) commands.push({ id: 'connect', label: t('commands.connect'), icon: 'plug' });
  try { await api.ui.setActions('command-palette', commands); } catch { /* older host */ }
}

