// Users & groups for Bulwark (SPEC.md): pages in Home > Administration, for the server's administrators.
import { createElement as h } from 'react';
import { getApi, setApi } from './lib/host.js';
import { checkAdmin, isAdmin } from './lib/admin.js';
import { AdminPage } from './ui/page.js';
import { SecondFactorsPage } from './ui/second-factors.js';
import { MailServerPage } from './ui/mail-server.js';
import { FilesServerPage } from './ui/files-server.js';

// Home's Administration section: one tile, to the users and groups (lip, 2026-12-19). The section was
// off from 2026-12-15; the second factors' and servers' pages stay in the code, without a tile.
export function adminPages(t) {
  return [{ id: 'users', title: t('tile.users'), icon: 'users', admin: true }];
}

export async function activate(api) {
  setApi(api);
  if (await checkAdmin(api)) {
    try { await api.ui.setPages(adminPages(api.i18n.t)); } catch { /* a webmail older than konbi106 has no Administration */ }
  }
}

// The administrators' page in Settings has a fixed height: Settings gives its pages none of their own.
function SettingsAdmin(props) {
  return h('div', { style: { height: 680, display: 'flex', flexDirection: 'column', overflowY: 'auto' } },
    h(AdminPage, { ...props, api: getApi() }));
}

export const slots = {
  // Users & groups is in Settings again (0.13.1), as well as in Administration: the page there
  // has a fixed height, Settings giving its pages none of their own.
  'settings-page': { component: SettingsAdmin, shouldShow: () => isAdmin() },
  // Each Administration page, drawn by the webmail where Home opens it. No isAdmin() here: a page's
  // frame never runs activate(), so it is always false there. Only an administrator gets the tile,
  // and the service checks again on every call.
  'app-page': { component: (props) => {
    const Page = { users: AdminPage, 'second-factor': SecondFactorsPage, 'mail-server': MailServerPage, 'file-server': FilesServerPage }[props.pageId];
    return Page ? h(Page, { ...props, api: getApi() }) : null;
  }, fill: true },
};
