// @vitest-environment jsdom
// The Memos page really mounted: the keys, and the tags' colours.
import { expect, it } from 'vitest';
import { act, createElement as h } from 'react';
import { createRoot } from 'react-dom/client';
import { setApi } from '../src/lib/host.js';
import { MemosPage } from '../src/ui/memos-page.js';

const memo = (n) => ({ name: `memos/${n}`, creator: 'users/a', content: `note ${n}`, visibility: 'PRIVATE', createTime: '2026-12-13T10:00:00Z', tags: ['projet'] });

it('moves from memo to memo with j and k, edits with e, and colours the tags as konbi does', async () => {
  globalThis.IS_REACT_ACT_ENVIRONMENT = true;
  const kept = [];
  const reply = (body) => ({ status: 200, body: JSON.stringify(body) });
  setApi({
    i18n: { locale: 'en', t: (k) => k }, storage: { get: async () => null, set: async (k, v, o) => { kept.push([k, v, o]); } }, toast: { error() {}, success() {} },
    proxy: {
      accounts: async () => ['memos', 'tags'].map((id) => ({ credentialId: id, connected: true, origin: `http://${id}` })),
      fetch: async (c, url) => {
        if (c === 'tags') return reply({ tags: [{ name: 'Projet', color: '#123456' }] });
        if (url.includes('/auth/')) return reply({ user: { name: 'users/a', username: 'a' } });
        if (url.includes(':getStats')) return reply({ tagCounts: { projet: 2 } });
        if (url.includes('/api/memos?')) return reply({ memos: [memo(1), memo(2)] });
        return reply({ name: 'users/a', username: 'a' });
      },
    },
  });
  const node = document.body.appendChild(document.createElement('div'));
  const root = createRoot(node);
  await act(async () => root.render(h(MemosPage)));
  await act(async () => { await new Promise((r) => setTimeout(r, 50)); });
  const key = (k, on = document.activeElement) => act(async () => { on.dispatchEvent(new KeyboardEvent('keydown', { key: k, bubbles: true, cancelable: true })); });
  const at = () => document.activeElement.dataset.memo;
  await key('j', document.body);
  expect(at()).toBe('memos/1');
  await key('j'); expect(at()).toBe('memos/2');
  await key('k'); expect(at()).toBe('memos/1');
  await key('e');
  expect(document.activeElement.tagName).toBe('TEXTAREA');
  expect(document.activeElement.value).toBe('note 1');
  await key('Escape');
  expect(at()).toBe('memos/1');
  await key('n');
  expect(document.activeElement.getAttribute('aria-label')).toBe('New memo');
  expect(node.querySelector('article button[type="button"][style*="rgb(18, 52, 86)"]')).not.toBeNull();
  // The tags heading is words only, and folds the tags away, kept with the account.
  const fold = node.querySelector('[data-testid="fold-memo-tags"]');
  expect(fold.textContent).toBe('Tags');
  expect(fold.getAttribute('aria-expanded')).toBe('true');
  expect(node.querySelector('nav button[aria-current], nav button:not([data-testid])') && [...node.querySelectorAll('nav button')].some((b) => b.textContent.startsWith('projet'))).toBe(true);
  await act(async () => fold.click());
  expect(fold.getAttribute('aria-expanded')).toBe('false');
  expect([...node.querySelectorAll('nav button')].some((b) => b.textContent.startsWith('projet'))).toBe(false);
  expect(kept).toContainEqual(['memosTagsFolded', true, { sync: true }]);
  act(() => root.unmount());
});
