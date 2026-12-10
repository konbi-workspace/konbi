// @vitest-environment jsdom
import { createElement as h } from 'react';
import { createRoot } from 'react-dom/client';
import { act } from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';

vi.mock('@plugin-host/ui', () => import('./kit.js'));

const { newsClient, NewsError } = await import('../src/lib/news.js');
const { activate } = await import('../src/index.js');
const { setApi } = await import('../src/lib/host.js');
const { NewsPage } = await import('../src/ui/news-page.js');

globalThis.IS_REACT_ACT_ENVIRONMENT = true;

const story = (over) => ({ url: 'https://a.test/1', title: 'A story', source: 'A', site: 'https://a.test/', at: 1790000000, theme: 'Lyon', count: 1, image: null, others: [], ...over });
const news = { ready: true, busy: false, tag: null, tags: [{ name: 'Lyon', count: 3 }], top: [], items: [story()] };

function fake(answers, connected = true) {
  const calls = [];
  const api = {
    i18n: { t: (key, vars) => (vars ? `${key} ${JSON.stringify(vars)}` : key), locale: 'fr' },
    ui: { setPages: vi.fn(), openExternalUrl: vi.fn() },
    proxy: {
      accounts: async () => (connected ? [{ credentialId: 'service', connected: true, origin: 'http://news-service:8000/' }] : []),
      fetch: async (_id, url, init) => {
        const path = url.replace('http://news-service:8000', '');
        calls.push([init.method, path, init.body && JSON.parse(init.body)]);
        const [status, body] = answers[`${init.method} ${path.split('?')[0]}`] ?? [404, { error: 'not found' }];
        return { status, body: JSON.stringify(body) };
      },
    },
  };
  return { api, calls };
}

let root, holder;
async function show(api) {
  setApi(api);
  holder = document.createElement('div');
  document.body.append(holder);
  root = createRoot(holder);
  await act(async () => { root.render(h(NewsPage)); });
}
afterEach(() => { act(() => root?.unmount()); holder?.remove(); root = null; });

describe('the page', () => {
  it('is added on the NEWS side, only with a key', async () => {
    const mine = fake({});
    await activate(mine.api);
    expect(mine.api.ui.setPages.mock.calls[0][0][0]).toMatchObject({ id: 'news', workspace: 'news', icon: 'rss' });
    const none = fake({}, false);
    await activate(none.api);
    expect(none.api.ui.setPages).not.toHaveBeenCalled();
  });

  it('shows the stories, and opens an article through the app', async () => {
    const { api } = fake({ 'GET /news': [200, news] });
    await show(api);
    expect(holder.textContent).toContain('A story');
    expect(holder.textContent).toContain('Lyon');
    const title = [...holder.querySelectorAll('button')].find((b) => b.textContent === 'A story');
    act(() => title.click());
    expect(api.ui.openExternalUrl).toHaveBeenCalledWith('https://a.test/1');
  });

  it('never opens what is not a web address', async () => {
    const { api } = fake({ 'GET /news': [200, { ...news, items: [story({ url: 'javascript:alert(1)' })] }] });
    await show(api);
    act(() => [...holder.querySelectorAll('button')].find((b) => b.textContent === 'A story').click());
    expect(api.ui.openExternalUrl).not.toHaveBeenCalled();
  });

  it('says that an account has no news', async () => {
    const { api } = fake({ 'GET /news': [403, { error: 'no access' }] });
    await show(api);
    expect(holder.textContent).toContain('app.none');
  });
});

describe('the client', () => {
  it('writes the query and reports refusals', async () => {
    const { api, calls } = fake({ 'DELETE /tags': [409, { error: 'last tag' }], 'GET /news': [200, news] });
    const client = newsClient(api);
    await client.news('Vie privée');
    expect(calls[0][1]).toBe('/news?tag=Vie%20priv%C3%A9e');
    await expect(client.removeTag('Lyon')).rejects.toEqual(new NewsError(409, 'last tag'));
  });
});
