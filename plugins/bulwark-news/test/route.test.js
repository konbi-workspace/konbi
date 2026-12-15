import { describe, expect, it } from 'vitest';
import { parseRoute, routePath } from '../src/lib/route.js';

describe('where Feed stands', () => {
  it('is all the news, a category or the sources, and the article open in it', () => {
    const url = 'https://exemple.fr/é/article?id=1&x=a/b';
    for (const at of [{ view: 'news', tag: null, selected: null }, { view: 'news', tag: 'Tech / web', selected: null }, { view: 'news', tag: 'read', selected: url }, { view: 'news', tag: null, selected: url }, { view: 'sources', tag: null, selected: null }]) {
      expect(parseRoute(routePath(at))).toEqual(at);
    }
    expect(routePath({ selected: url }).split('/')).toHaveLength(2);
    expect(parseRoute('tag/Actualit%C3%A9').tag).toBe('Actualité');
  });
});
