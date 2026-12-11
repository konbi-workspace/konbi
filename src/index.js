// Users & groups for Bulwark (SPEC.md): a page in Settings, for the server's administrators.
import { createElement as h } from 'react';
import { getApi, setApi } from './lib/host.js';
import { checkAdmin, isAdmin } from './lib/admin.js';
import { AdminPage } from './ui/page.js';
import { withCredits } from './ui/credits.js';

export async function activate(api) {
  setApi(api);
  await checkAdmin(api);
}

const slot = (Component) => (props) => h(Component, { ...props, api: getApi() });
// shouldShow decides whether Settings lists the page at all (not only whether it draws).
export const slots = { 'settings-page': { component: withCredits(slot(AdminPage)), shouldShow: () => isAdmin() } };
