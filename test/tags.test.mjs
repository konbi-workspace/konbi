import { describe, expect, it } from 'vitest';
import { setTag, tagsForPhotos } from '../src/lib/tags.js';
import { parseRoute, routePath } from '../src/lib/routes.js';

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
