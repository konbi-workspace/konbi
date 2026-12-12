// konbi's account for Bulwark: one's picture (Settings > Account), one's password
// (Settings > Security), and the team's pictures beside their mail.
import { createElement as h } from 'react';
import { getApi, setApi } from './lib/host.js';
import { createAvatars } from './lib/avatars.js';
import { PasswordPage } from './ui/page.js';
import { PhotoSection } from './ui/photo.js';
import { Credits } from './ui/credits.js';

let pictureOf = async () => null;

export async function activate(api) {
  setApi(api);
  pictureOf = createAvatars(api);
}

export const hooks = {
  async onAvatarResolve(current, who) {
    return current ?? (await pictureOf(who?.email)) ?? undefined;
  },
};

// The webmail puts each part on its own page and says which; alone, the plugin shows both.
function AccountPage(props) {
  const api = getApi();
  const photo = props.section !== 'password' ? h(PhotoSection, { api }) : null;
  const password = props.section !== 'photo'
    ? h('div', null,
      h(PasswordPage, { ...props, api }),
      h('details', null, h('summary', { style: { cursor: 'pointer', opacity: 0.7, padding: '4px' } }, api.i18n.t('credits')), h(Credits, { api })))
    : null;
  return h('div', null, photo, password);
}

export const slots = { 'settings-page': { component: AccountPage } };
