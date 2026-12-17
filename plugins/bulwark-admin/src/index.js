// Users & groups for Bulwark (SPEC.md): pages in Home > Administration, for the server's administrators.
import { createElement as h } from 'react';
import { getApi, setApi } from './lib/host.js';
import { checkAdmin, isAdmin } from './lib/admin.js';
import { AdminPage } from './ui/page.js';
import { SecondFactorsPage } from './ui/second-factors.js';
import { MailServerPage } from './ui/mail-server.js';
import { FilesServerPage } from './ui/files-server.js';

// Home's Administration section (webmail konbi106): Users & groups (in Settings until 0.13.0),
// the second factors and the two servers' own pages, whose consoles are one link away at their foot.
export function adminPages(t) {
  return [
    { id: 'users', title: t('page.title'), icon: 'users', admin: true },
    { id: 'second-factor', title: t('mfa.title'), icon: 'shield-lock', admin: true },
    { id: 'mail-server', title: t('mail.title'), icon: 'mail-cog', admin: true },
    { id: 'file-server', title: t('files.title'), icon: 'server-cog', admin: true },
  ];
}

// Home > Administration is switched off for now (lip, 2026-12-15: "bancale"): the pages stay in
// the code, but none is registered, so Home shows no such section. Users & groups is in Settings.
const HOME_ADMINISTRATION = false;

export async function activate(api) {
  setApi(api);
  if (await checkAdmin(api) && HOME_ADMINISTRATION) {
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
  // Each Administration page, drawn by the webmail where Home opens it.
  'app-page': { component: (props) => {
    if (!isAdmin()) return null;
    const Page = { users: AdminPage, 'second-factor': SecondFactorsPage, 'mail-server': MailServerPage, 'file-server': FilesServerPage }[props.pageId];
    return Page ? h(Page, { ...props, api: getApi() }) : null;
  }, fill: true },
};
