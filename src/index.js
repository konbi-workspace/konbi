// Chat for Bulwark (konbi). See SPEC.md.
import { MeetingsPage } from './ui/meetings-page.js';
import { showPages } from './lib/pages.js';
import './lib/browser-storage.js';
import { createElement as h } from 'react';
import { accountPressed, callEvent, opened, startBackground } from './lib/background.js';
import { getApi, setApi } from './lib/host.js';
import { parsePath } from './lib/route.js';
import { ChatPage } from './ui/chat-page.js';
import { ProofPage } from './ui/proof-page.js';
import { ChatDesign } from './ui/design/chat-design.js';
import { SettingsSection } from './ui/settings-section.js';
import { StatusDialog } from './ui/status-dialog.js';

export async function activate(api) {
  setApi(api);
  // TALK is only for who is given a key: the team.
  let mine = [];
  try { mine = await api.proxy.accounts(); } catch { mine = []; }
  if (!mine?.some((a) => a.credentialId === 'api' && a.connected)) return;
  await showPages(api);
  startBackground(api);
}

export const hooks = {
  /** A press on one of Chat's pop-ups. */
  onNotificationClick: ({ tag } = {}) => opened(getApi(), tag),
  /** A call of Chat's changed in the webmail's bar. */
  onCallChange: (event) => callEvent(event),
  /** A press on one of Chat's entries in the account menu: one's status. */
  onAccountMenu: ({ id } = {}) => accountPressed(String(id)),
};

/** The app; below it, the design reference (/apps/chat/design) and the M0 test page. */
function AppPage({ pageId, path }) {
  if (pageId === 'meetings') return h(MeetingsPage);
  const { page } = parsePath(path);
  if (page === 'design') return h(ChatDesign);
  return page === 'proof' ? h(ProofPage) : h(ChatPage, { path });
}

export const slots = { 'app-page': { component: AppPage, fill: true }, 'settings-section': { component: SettingsSection }, 'plugin-dialog': { component: StatusDialog } };
