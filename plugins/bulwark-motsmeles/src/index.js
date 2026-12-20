// Games for Bulwark (konbi): a new word search and a new sudoku every day, opened from Home
// (their pages fill Calendar's content area, with no entry in its menu). See README.md.
import { createElement as h } from 'react';
import { getApi, setApi } from './lib/host.js';
import { GamePage } from './ui/game-page.js';
import { SudokuPage } from './ui/sudoku-page.js';

export async function activate(api) {
  setApi(api);
  const t = getApi().i18n.t;
  await api.ui.setPages([
    { id: 'wordsearch', title: t('page.title'), icon: 'puzzle', calendar: true, noMenu: true },
    { id: 'sudoku', title: t('sudoku.title'), icon: 'puzzle', calendar: true, noMenu: true },
  ]);
}

const Page = (props) => h(props?.pageId === 'sudoku' ? SudokuPage : GamePage);
export const slots = { 'app-page': { component: Page } };
