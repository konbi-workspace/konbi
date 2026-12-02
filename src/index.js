// konbi Admin for Bulwark (SPEC.md). Version 0.1: the screens with sample data.
import { createElement as h } from 'react';
import { getApi, setApi } from './lib/host.js';
import { AdminPage } from './ui/page.js';

export async function activate(api) {
  setApi(api);
  await api.ui.setPages([{ id: 'admin', title: api.i18n.t('page.title'), icon: 'shield', order: 110 }]);
}

const slot = (Component) => (props) => h(Component, { ...props, api: getApi() });
export const slots = { 'app-page': { component: slot(AdminPage), fill: true } };
