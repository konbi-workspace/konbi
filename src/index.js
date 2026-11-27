// Photos for Bulwark (konbi): Immich inside Bulwark. Proof of concept, see SPEC.md.
import { setApi } from './lib/host.js';
import { PhotosPage } from './ui/photos-page.js';

export async function activate(api) {
  setApi(api);
  await api.ui.setPages([{ id: 'photos', title: api.i18n.t('page.title'), icon: 'photo' }]);
}

export const slots = {
  'app-page': { component: PhotosPage, fill: true },
};
