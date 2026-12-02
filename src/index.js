// konbi Password for Bulwark: a page in Settings to change one's own password.
import { createElement as h } from 'react';
import { getApi, setApi } from './lib/host.js';
import { PasswordPage } from './ui/page.js';

export async function activate(api) { setApi(api); }

export const slots = { 'settings-page': { component: (props) => h(PasswordPage, { ...props, api: getApi() }) } };
