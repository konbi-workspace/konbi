// @vitest-environment jsdom
// Spaces of Memos on the page: accept an invitation, open the space, write in it.
import { expect, it } from 'vitest';
import { act, createElement as h } from 'react';
import { createRoot } from 'react-dom/client';
import { setApi } from '../src/lib/host.js';
import { MemosPage } from '../src/ui/memos-page.js';
import { filterFor } from '../src/lib/memos.js';

it('filters a space', () => {
  expect(filterFor({ space: 'spaces/x' })).toBe('parent == null && space == "spaces/x"');
});

it('accepts an invitation, then writes memos into the space', async () => {
  globalThis.IS_REACT_ACT_ENVIRONMENT = true;
  let joined = false; const posts = []; const lists = [];
  const reply = (body) => ({ status: 200, body: JSON.stringify(body) });
  setApi({
    i18n: { locale: 'en', t: (k) => k }, storage: { get: async () => null, set: async () => {} }, toast: { error() {}, success() {} },
    proxy: {
      accounts: async () => [{ credentialId: 'memos', connected: true, origin: 'http://memos' }],
      fetch: async (c, url, init) => {
        if (init?.method === 'POST') { posts.push([url.replace('http://memos', ''), JSON.parse(init.body)]); if (url.endsWith(':accept')) joined = true; return reply({ name: 'memos/9' }); }
        if (url.includes('/auth/')) return reply({ user: { name: 'users/a', username: 'a' } });
        if (url.includes(':getStats')) return reply({ tagCounts: {} });
        if (url.endsWith('/spaceInvitations')) return reply({ spaceInvitations: joined ? [] : [{ name: 'spaces/x/invitations/a', space: { title: 'Two of us' } }] });
        if (url.endsWith('/api/spaces')) return reply({ spaces: joined ? [{ name: 'spaces/x', title: 'Two of us' }] : [] });
        if (url.includes('/api/memos?')) { lists.push(decodeURIComponent(url)); return reply({ memos: joined ? [{ name: 'memos/1', creator: 'users/a', content: 'hi', visibility: 'SPACE', space: 'spaces/x', createTime: '2026-12-19T10:00:00Z' }] : [] }); }
        return reply({ name: 'users/a', username: 'a' });
      },
    },
  });
  const node = document.body.appendChild(document.createElement('div'));
  const root = createRoot(node);
  const settle = () => act(async () => { await new Promise((r) => setTimeout(r, 40)); });
  const button = (text, within = node) => [...within.querySelectorAll('button')].find((b) => b.textContent === text);
  await act(async () => root.render(h(MemosPage)));
  await settle();
  const banner = node.querySelector('[data-testid="space-invitation"]');
  expect(banner).not.toBeNull();
  await act(async () => button('Accept', banner).click());
  await settle();
  expect(posts[0][0]).toBe('/api/spaces/x/invitations/a:accept');
  expect(node.querySelector('[data-testid="space-invitation"]')).toBeNull();
  expect(node.querySelector('[data-testid="memo-space"]').textContent).toBe('Two of us');
  await act(async () => button('Two of us', node.querySelector('nav')).click());
  await settle();
  expect(lists.at(-1)).toContain('space == "spaces/x"');
  const field = node.querySelector('[data-testid="memo-editor"] textarea');
  await act(async () => { Object.getOwnPropertyDescriptor(window.HTMLTextAreaElement.prototype, 'value').set.call(field, 'note'); field.dispatchEvent(new Event('input', { bubbles: true })); });
  await act(async () => field.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', ctrlKey: true, bubbles: true })));
  await settle();
  expect(posts.at(-1)).toEqual(['/api/memos', { content: 'note', visibility: 'SPACE', state: 'NORMAL', space: 'spaces/x' }]);
  act(() => root.unmount());
});
