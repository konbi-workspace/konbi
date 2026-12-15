// Mots mêlés for Bulwark (konbi): a new word search every day, inside Calendar. See README.md.
import { getApi, setApi } from './lib/host.js';
import { GamePage } from './ui/game-page.js';

export async function activate(api) {
  setApi(api);
  await api.ui.setPages([{ id: 'wordsearch', title: getApi().i18n.t('page.title'), icon: 'puzzle', calendar: true }]);
}

export const slots = { 'app-page': { component: GamePage } };
