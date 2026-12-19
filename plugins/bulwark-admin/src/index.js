// Users & groups for Bulwark (SPEC.md): pages in Home > Administration, for the server's administrators.
import { createElement as h } from 'react';
import { getApi, setApi } from './lib/host.js';
import { checkAdmin, isAdmin } from './lib/admin.js';
import { AdminPage } from './ui/page.js';
import { SecondFactorsPage } from './ui/second-factors.js';
import { MailServerPage } from './ui/mail-server.js';
import { FilesServerPage } from './ui/files-server.js';

// Home's Administration section (lip, 2026-12-19): the users and groups, the mail and file servers. The
// section was off from 2026-12-15; the second factors' page has no tile.
export function adminPages(t) {
  return [
    { id: 'users', title: t('tile.users'), icon: 'users', admin: true },
    { id: 'mail-server', title: t('tile.mail'), icon: 'mail-cog', admin: true },
    { id: 'file-server', title: t('tile.files'), icon: 'server-cog', admin: true },
  ];
}

export async function activate(api) {
  setApi(api);
  if (await checkAdmin(api)) {
    try { await api.ui.setPages(adminPages(api.i18n.t)); } catch { /* a webmail older than konbi106 has no Administration */ }
  }
}

export const slots = {
  // Each Administration page, drawn by the webmail where Home opens it. No isAdmin() here: a page's
  // frame never runs activate(), so it is always false there. Only an administrator gets the tile,
  // and the service checks again on every call.
  'app-page': { component: (props) => {
    const Page = { users: AdminPage, 'second-factor': SecondFactorsPage, 'mail-server': MailServerPage, 'file-server': FilesServerPage }[props.pageId];
    return Page ? h(Page, { ...props, api: getApi() }) : null;
  }, fill: true },
};
