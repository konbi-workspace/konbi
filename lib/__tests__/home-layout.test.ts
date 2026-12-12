import { describe, it, expect } from 'vitest';
import { homeLayoutOf, phoneApps, DEFAULT_HOME_LAYOUT } from '../home/layout';

const apps = ['calendar', 'contacts', 'drive/drive', 'photos/photos', 'news/news', 'chat/chat', 'chat/memos', 'vault/vault'];

describe('home layout', () => {
  it('keeps contacts, vault and memos off a phone bar by default, five apps at most', () => {
    expect(phoneApps(DEFAULT_HOME_LAYOUT, apps)).toEqual(['calendar', 'drive/drive', 'photos/photos', 'news/news', 'chat/chat']);
  });
  it('takes the chosen apps in their order, leaving out those that are gone', () => {
    expect(phoneApps(homeLayoutOf({ phone: ['vault/vault', 'gone/app', 'calendar'] }), apps)).toEqual(['vault/vault', 'calendar']);
  });
  it('reads anything a sync may leave', () => {
    expect(homeLayoutOf('nonsense')).toEqual(DEFAULT_HOME_LAYOUT);
  });
});
