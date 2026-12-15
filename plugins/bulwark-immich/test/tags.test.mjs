import { describe, expect, it } from 'vitest';
import { setTag, tagsForPhotos } from '../src/lib/tags.js';
import { ASSET_VIEWS, parseRoute, routePath } from '../src/lib/routes.js';
import { dragged, droppedIds, isPhotoDrag, PHOTOS } from '../src/lib/drag.js';

function host(calls) {
  return { proxy: {
    accounts: async () => [{ credentialId: 'tags', connected: true, origin: 'http://service' }, { credentialId: 'immich-tags', connected: true, origin: 'https://photos' }],
    fetch: async (c, url, o) => { calls.push([c, o.method, url, o.body]); return { status: 200, body: JSON.stringify(c === 'tags' ? { tags: [{ id: 'a', name: 'Projet/Est', color: '#000' }] } : [{ id: 'T1', value: 'Projet-Est' }]) }; },
  } };
}

describe('tags on photos', () => {
  it('offers the person\'s own tags, made in Immich under the same name, and sets them', async () => {
    const calls = [];
    const api = host(calls);
    expect(await tagsForPhotos(api)).toMatchObject([{ id: 'a', photoId: 'T1' }]);
    expect(calls[1]).toEqual(['immich-tags', 'PUT', 'https://photos/api/tags', JSON.stringify({ tags: ['Projet-Est'] })]);
    await setTag(api, 'T1', ['x'], false);
    expect(calls[2].slice(1)).toEqual(['DELETE', 'https://photos/api/tags/T1/assets', JSON.stringify({ ids: ['x'] })]);
  });
  it('has an address for a tag\'s photos', () => {
    expect(parseRoute(routePath('tag', 'T1'))).toEqual({ kind: 'tag', id: 'T1' });
  });
});

describe('a tag in the menu', () => {
  it('has a view that draws its photos', () => {
    expect(ASSET_VIEWS).toContain(parseRoute('tags/T1').kind);
  });
  it('takes the whole selection when one of it is dragged, else the one dragged', () => {
    expect(dragged('a', new Set(['a', 'b']))).toEqual(['a', 'b']);
    expect(dragged('c', new Set(['a']))).toEqual(['c']);
    const e = { dataTransfer: { types: [PHOTOS], getData: () => '["a","b"]' } };
    expect(isPhotoDrag(e) && droppedIds(e)).toEqual(['a', 'b']);
  });
});
