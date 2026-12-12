import { describe, it, expect } from 'vitest';
import { homeLayoutOf, orderWidgets, phoneApps, DEFAULT_HOME_LAYOUT } from '../home/layout';
import { checkHomeWidget } from '../plugin-sandbox/home-widgets';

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
  it('puts new widgets last, shown', () => {
    expect(orderWidgets([{ id: 'tasks', wide: true }, { id: 'gone' }], ['mail', 'tasks'])).toEqual([
      { id: 'tasks', wide: true, hidden: false }, { id: 'mail', wide: false, hidden: false },
    ]);
  });
  it('takes a plugin widget as data only, six rows at most', () => {
    const widget = checkHomeWidget({ pageId: 'drive', title: 'Drive', rows: Array.from({ length: 9 }, (_, i) => ({ title: `f${i}`, html: '<b>' })) });
    expect(widget?.rows).toHaveLength(6);
    expect(widget?.rows[0]).toEqual({ title: 'f0' });
    expect(() => checkHomeWidget({ pageId: '../x', title: 't', rows: [] })).toThrow();
  });
});
