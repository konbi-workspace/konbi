// konbi Password for Bulwark: a page in Settings to change one's own password.
import { createElement as h } from 'react';
import { getApi, setApi } from './lib/host.js';
import { PasswordPage } from './ui/page.js';
import { withCredits } from './ui/credits.js';

export async function activate(api) { setApi(api); }

export const slots = { 'settings-page': { component: withCredits((props) => h(PasswordPage, { ...props, api: getApi() })) } };
