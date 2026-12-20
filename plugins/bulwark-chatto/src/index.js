// Chat for Bulwark (konbi). See SPEC.md.
import { useShellEvents } from './lib/shell-header.js';
import { MemosPage } from './ui/memos-page.js';
import { hasMemos, memosApi } from './lib/memos.js';
import { fromMail } from './lib/memo-text.js';
import { dateTimeLabel } from './lib/timeline.js';
import { tr } from './lib/i18n.js';
import { MeetingsPage } from './ui/meetings-page.js';
import { showPages } from './lib/pages.js';
import './lib/browser-storage.js';
import { createElement as h } from 'react';
import { accountPressed, callEvent, opened, startBackground, nowPlaying } from './lib/background.js';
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
  if (await hasMemos(api)) await api.ui.setActions('reader-actions', [{ id: 'memo', label: tr('Save as memo'), icon: 'edit' }]).catch(() => {});
  startBackground(api);
}

export const hooks = {
  /** "Save as memo" on an open e-mail: a private memo of its subject, sender and text. */
  onAction: async ({ surface, actionId, context } = {}) => {
    if (surface !== 'reader-actions' || actionId !== 'memo' || !context?.emailId) return;
    const api = getApi();
    try {
      const email = await api.email.get(context.emailId);
      await memosApi(api).create(fromMail(email, email.receivedAt ? dateTimeLabel(new Date(email.receivedAt)) : ''));
      api.toast.success(tr('Kept in your memos.'));
    } catch { api.toast.error(tr('The memo couldn’t be saved.')); }
  },
  /** A press on one of Chat's pop-ups. */
  onNotificationClick: ({ tag } = {}) => opened(getApi(), tag),
  /** A call of Chat's changed in the webmail's bar. */
  onCallChange: (event) => callEvent(event),
  /** A song heard in Drive, shared by the person: their status while it plays. */
  onNowPlaying: ({ title } = {}) => nowPlaying(typeof title === 'string' ? title : null),
  /** A press on one of Chat's entries in the account menu: one's status. */
  onAccountMenu: ({ id } = {}) => accountPressed(String(id)),
};

/** The app; below it, the design reference (/apps/chat/design) and the M0 test page. */
function AppPage({ pageId, path, headerPress, menuTick }) {
  useShellEvents(headerPress, menuTick);
  if (pageId === 'meetings') return h(MeetingsPage);
  if (pageId === 'memos') return h(MemosPage, { path });
  // Meetings: Chat's other tab, in the same frame as the conversations.
  if (/^\/*meetings\/?$/.test(path ?? '')) return h(MeetingsPage);
  const { page } = parsePath(path);
  if (page === 'design') return h(ChatDesign);
  return page === 'proof' ? h(ProofPage) : h(ChatPage, { path });
}

export const slots = { 'app-page': { component: AppPage, fill: true }, 'settings-section': { component: SettingsSection }, 'plugin-dialog': { component: StatusDialog } };
