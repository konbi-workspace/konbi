// Users & groups for Bulwark (SPEC.md): a page in Settings, for the server's administrators.
import { createElement as h } from 'react';
import { getApi, setApi } from './lib/host.js';
import { checkAdmin, isAdmin } from './lib/admin.js';
import { AdminPage } from './ui/page.js';
import { SecondFactorsPage } from './ui/second-factors.js';
import { MailServerPage } from './ui/mail-server.js';
import { FilesServerPage } from './ui/files-server.js';

// Home's Administration section (webmail konbi106): the second factors and the two servers'
// own pages. Their consoles are one link away, at the foot of those pages.
export function adminPages(t) {
  return [
    { id: 'second-factor', title: t('mfa.title'), icon: 'shield-lock', admin: true },
    { id: 'mail-server', title: t('mail.title'), icon: 'mail-cog', admin: true },
    { id: 'file-server', title: t('files.title'), icon: 'server-cog', admin: true },
  ];
}
import { withCredits } from './ui/credits.js';

export async function activate(api) {
  setApi(api);
  if (await checkAdmin(api)) {
    try { await api.ui.setPages(adminPages(api.i18n.t)); } catch { /* an older webmail: the Settings page is still there */ }
  }
}

const slot = (Component) => (props) => h(Component, { ...props, api: getApi() });
// shouldShow decides whether Settings lists the page at all (not only whether it draws).
export const slots = {
  'settings-page': { component: withCredits(slot(AdminPage)), shouldShow: () => isAdmin() },
  // A console's page has its link: Home opens it in a tab; reached by its address, it says so.
  'app-page': { component: (props) => {
    if (!isAdmin()) return null;
    const Page = { 'second-factor': SecondFactorsPage, 'mail-server': MailServerPage, 'file-server': FilesServerPage }[props.pageId];
    return Page ? h(Page, { ...props, api: getApi() }) : null;
  }, fill: true },
};
