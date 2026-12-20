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
const { step } = await import('../src/lib/read.js');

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
  await act(async () => { await new Promise((r) => setTimeout(r, 0)); });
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

  it('reads an article beside the list, and opens its site through the app', async () => {
    const article = { ...story(), site: 'https://a.test/', whole: true, blocks: [{ type: 'p', runs: [{ t: 'The whole text, ' }, { t: 'a link', href: 'https://b.test/' }] }, { type: 'li', runs: [{ t: 'one' }] }] };
    const { api, calls } = fake({ 'GET /news': [200, news], 'GET /article': [200, article] });
    await show(api);
    expect(holder.textContent).toContain('pane.nothing');
    await act(async () => { holder.querySelector('[data-testid=story] button[type=button]').click(); });
    expect(calls.at(-1)[1]).toBe('/article?url=https%3A%2F%2Fa.test%2F1');
    expect(holder.querySelector('[data-testid=article]').textContent).toContain('The whole text, a link');
    expect(holder.querySelectorAll('[data-testid=article] li')).toHaveLength(1);
    act(() => holder.querySelector('[data-testid=article] a').click());
    expect(api.ui.openExternalUrl).toHaveBeenCalledWith('https://b.test/');
  });

  it('says that only an excerpt could be read, and never opens what is not a web address', async () => {
    const bad = 'javascript:alert(1)';
    const article = { ...story(), url: bad, site: bad, whole: false, blocks: [{ type: 'p', runs: [{ t: 'x', href: bad }] }] };
    const { api } = fake({ 'GET /news': [200, { ...news, items: [story({ url: bad })] }], 'GET /article': [200, article] });
    await show(api);
    await act(async () => { holder.querySelector('[data-testid=story]').click(); });
    expect(holder.textContent).toContain('pane.summary');
    act(() => holder.querySelector('[data-testid=article] a').click());
    expect(api.ui.openExternalUrl).not.toHaveBeenCalled();
  });

  it('keeps the reading language and offers the original of a translation', async () => {
    const translated = { ...story(), whole: true, from: 'en', original: false, blocks: [{ type: 'p', runs: [{ t: 'Texte' }] }] };
    const { api, calls } = fake({ 'GET /news': [200, { ...news, language: { choice: 'auto', to: 'fr' } }], 'GET /article': [200, translated] });
    await show(api);
    expect(calls[0][1]).toContain('ui=fr');
    expect(holder.querySelector('[data-testid=language]').textContent).toContain('language.title');
    await act(async () => { holder.querySelector('[data-testid=story]').click(); });
    expect(holder.querySelector('[data-testid=translated]').textContent).toContain('language.from.en');
    await act(async () => { holder.querySelector('[data-testid=translated] button').click(); });
    expect(calls.at(-1)[1]).toBe('/article?url=https%3A%2F%2Fa.test%2F1&original=1');
  });

  it('shows the flag of a language, and none for one it does not know', async () => {
    const { api } = fake({ 'GET /news': [200, { ...news, items: [story({ lang: 'de' }), story({ url: 'https://a.test/2', lang: null })] }] });
    await show(api);
    expect([...holder.querySelectorAll('[data-testid=story] svg')].map((x) => x.getAttribute('data-lang'))).toEqual(['de']);
    expect(holder.querySelector('[data-testid=story] svg').getAttribute('aria-label')).toBe('allemand');
  });

  it('chooses the reading language in a list with flags', async () => {
    const { api, calls } = fake({ 'GET /news': [200, { ...news, language: { choice: 'auto', to: 'fr' } }], 'POST /language': [200, {}] });
    await show(api);
    const box = holder.querySelector('[data-testid=language]');
    await act(async () => { box.querySelector('[aria-haspopup=listbox]').click(); });
    expect([...box.querySelectorAll('[role=option]')].map((o) => o.querySelector('svg')?.getAttribute('data-lang') ?? null)).toEqual(['fr', 'en', 'fr', 'de', 'ja', null]);
    await act(async () => { box.querySelector('[data-value=de]').click(); });
    expect(box.querySelector('[role=listbox]')).toBeNull();
    expect(calls.find((c) => c[0] === 'POST')).toEqual(['POST', '/language', { choice: 'de', ui: 'fr' }]);
  });

  it('is framed with a menu and a header', async () => {
    const { api, calls } = fake({ 'GET /news': [200, news], 'GET /sources': [200, { themes: ['Lyon'], groups: [] }] });
    await show(api);
    const title = () => holder.querySelector('[data-testid=title]').textContent;
    expect(title()).toBe('tags.all');
    await act(async () => { holder.querySelector('[data-testid=nav-tag]').click(); });
    expect(title()).toBe('Lyon');
    expect(calls.at(-1)[1]).toBe('/news?tag=Lyon&unread=1&ui=fr');
    await act(async () => { holder.querySelector('[data-testid=nav-sources]').click(); });
    expect(title()).toBe('view.sources');
    expect(holder.textContent).toContain('add.title');
  });

  it('walks the list with the keys, and marks what is opened as read', async () => {
    const two = { ...news, items: [story(), story({ url: 'https://a.test/2', title: 'Second', theme: 'Lyon' })] };
    const { api, calls } = fake({ 'GET /news': [200, two], 'GET /article': [404, {}], 'POST /read': [200, { count: 1 }] });
    await show(api);
    const press = (key, extra = {}) => act(async () => { window.dispatchEvent(new KeyboardEvent('keydown', { key, bubbles: true, cancelable: true, ...extra })); });
    const marks = () => calls.filter((c) => c[1] === '/read').map((c) => c[2]);
    await press('j');
    await press('j');
    expect(marks()).toEqual([{ urls: ['https://a.test/1'], read: true }, { urls: ['https://a.test/2'], read: true }]);
    await press('m');
    expect(marks().at(-1)).toEqual({ urls: ['https://a.test/2'], read: false });
    await press('v');
    expect(api.ui.openExternalUrl).toHaveBeenCalledWith('https://a.test/2');
    await press('j', { ctrlKey: true });
    expect(marks()).toHaveLength(3);
    await press('A', { shiftKey: true });
    expect(marks().at(-1)).toEqual({ all: true, tag: null });
    const lists = () => calls.filter((c) => c[1].startsWith('/news')).map((c) => c[1]);
    expect(lists()[0]).toBe('/news?unread=1&ui=fr');
    await press('u');
    expect(lists().at(-1)).toBe('/news?ui=fr');
    await press('?');
    expect(holder.querySelector('[data-testid=help]')).not.toBeNull();
  });

  it('goes round the list', () => {
    expect(step(['a', 'b', 'c'], 'c', 1)).toBe('a');
    expect(step(['a', 'b', 'c'], 'a', -1)).toBe('c');
    expect(step(['a', 'b', 'c'], null, 1)).toBe('a');
    expect(step(['a', 'b', 'c'], 'b', 1)).toBe('c');
  });

  it('takes a removed source off the list before the server has answered', async () => {
    const followed = [{ feed: 1, name: 'Mine', site: 'https://a.test/', count: 2 }];
    const { api } = fake({ 'GET /news': [200, news], 'GET /sources': [200, { themes: ['Lyon'], groups: [{ theme: 'Lyon', followed, offers: [] }] }] });
    const answer = api.proxy.fetch;
    let done;
    api.proxy.fetch = async (id, url, init) => {
      if (init.method === 'DELETE') { await new Promise((go) => { done = go; }); followed.length = 0; return { status: 200, body: '{"ok":true}' }; }
      return answer(id, url, init);
    };
    await show(api);
    await act(async () => { holder.querySelector('[data-testid=nav-sources]').click(); });
    expect(holder.textContent).toContain('Mine');
    await act(async () => { [...holder.querySelectorAll('button')].find((b) => b.textContent === 'source.remove').click(); });
    expect(holder.textContent).not.toContain('Mine');
    expect(holder.textContent).toContain('app.working');
    await act(async () => { done(); });
    expect(holder.textContent).toContain('source.removed');
  });

  it('says that an account has no news', async () => {
    const { api } = fake({ 'GET /news': [403, { error: 'no access' }] });
    await show(api);
    expect(holder.textContent).toContain('app.none');
  });
});

describe('the client', () => {
  it('asks for pictures together, and for the ones not ready one by one, four at a time', async () => {
    const { api } = fake({});
    const asked = [];
    const open = [];
    api.proxy.fetch = (_id, url) => new Promise((answer) => {
      asked.push(url.replace('http://news-service:8000', ''));
      open.push(() => answer(url.includes('/images?') ? { status: 200, body: JSON.stringify({ k0: btoa('abc') }) } : { status: 404, body: new ArrayBuffer(0) }));
    });
    vi.stubGlobal('Blob', class { constructor(parts) { this.parts = parts; } });
    URL.createObjectURL = () => 'blob:x';
    const client = newsClient(api);
    const all = Array.from({ length: 10 }, (_, i) => client.picture(`k${i}`));
    await vi.waitFor(() => expect(open).toHaveLength(1));
    expect(asked[0]).toBe(`/images?keys=${Array.from({ length: 10 }, (_, i) => `k${i}`).join(',')}`);
    open.splice(0).forEach((answer) => answer());
    await vi.waitFor(() => expect(open).toHaveLength(4));            // the nine the server had not ready: four at a time
    open.splice(0).forEach((answer) => answer());
    await vi.waitFor(() => expect(open).toHaveLength(4));
    open.splice(0).forEach((answer) => answer());
    await vi.waitFor(() => expect(open).toHaveLength(1));
    open.splice(0).forEach((answer) => answer());
    const got = await Promise.all(all);
    expect(got[0]).not.toBe(null);
    expect(got.slice(1)).toEqual(Array(9).fill(null));
  });

  it('keeps the last news to show them at once next time', async () => {
    const { api } = fake({ 'GET /news': [200, news] });
    const store = new Map();
    api.storage = { get: (k) => store.get(k), set: (k, v) => { store.set(k, v); } };
    const client = newsClient(api);
    expect(await client.lastNews(null, true)).toBe(null);
    await client.news(null, true, 1);
    expect(await client.lastNews(null, true)).toEqual(news);
    expect(await client.lastNews('Lyon', true)).toBe(null);          // each list has its own
  });

  it('writes the query and reports refusals', async () => {
    const { api, calls } = fake({ 'DELETE /tags': [409, { error: 'last tag' }], 'GET /news': [200, news] });
    const client = newsClient(api);
    await client.news('Vie privée');
    expect(calls[0][1]).toBe('/news?tag=Vie%20priv%C3%A9e&ui=fr');
    await expect(client.removeTag('Lyon')).rejects.toEqual(new NewsError(409, 'last tag'));
  });
});

describe('the address', () => {
  const article = { ...story(), site: 'https://a.test/', whole: true, blocks: [{ type: 'p', runs: [{ t: 'Text' }] }] };
  it('takes a step for an open article, and Escape goes back over it', async () => {
    const { api } = fake({ 'GET /news': [200, news], 'GET /article': [200, article] });
    api.ui.openPage = vi.fn(async () => true);
    api.ui.goBack = vi.fn(async () => true);
    await show(api);
    await act(async () => { holder.querySelector('[data-testid=story] button[type=button]').click(); });
    expect(api.ui.openPage).toHaveBeenLastCalledWith('news', expect.stringMatching(/^read\/[\w-]+$/), undefined);
    await act(async () => { window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape' })); });
    expect(api.ui.goBack).toHaveBeenCalledTimes(1);
    expect(holder.textContent).toContain('pane.nothing');
  });
  it('shows what the address names, and follows it when Back changes it', async () => {
    const { api, calls } = fake({ 'GET /news': [200, news], 'GET /article': [200, article] });
    setApi(api);
    holder = document.createElement('div');
    document.body.append(holder);
    root = createRoot(holder);
    await act(async () => { root.render(h(NewsPage, { path: 'tag/Lyon' })); });
    expect(holder.querySelector('[data-testid=title]').textContent).toBe('Lyon');
    expect(calls.some(([, url]) => url.includes('tag=Lyon'))).toBe(true);
    await act(async () => { root.render(h(NewsPage, { path: '' })); });
    expect(holder.querySelector('[data-testid=title]').textContent).toBe('tags.all');
  });
});
