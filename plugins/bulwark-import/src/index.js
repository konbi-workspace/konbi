// Settings > Import: bring one's Gmail into one's mailbox. The work is import-service's (konbi/infra).
import { createElement as h } from 'react';
import { getApi, setApi } from './lib/host.js';
import { ImportPage } from './ui/page.js';

export async function activate(api) {
  setApi(api);
}

function Page() {
  return h(ImportPage, { api: getApi() });
}

export const slots = { 'settings-page': { component: Page } };
