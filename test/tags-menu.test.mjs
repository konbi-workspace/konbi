// @vitest-environment jsdom
// The tags of the menu, really mounted: they arrive after the first draw.
import { expect, it, vi } from 'vitest';
import { act, createElement as h } from 'react';
import { createRoot } from 'react-dom/client';

const { TagsNav } = await import('../src/ui/photos-page.js');

it('lists the tags once they are read, and takes photos dropped on one', async () => {
  globalThis.IS_REACT_ACT_ENVIRONMENT = true;
  const sent = [];
  const api = {
    i18n: { t: (k) => k }, storage: { get: async () => null, set: async () => {} }, toast: { success: vi.fn(), error: vi.fn() },
    proxy: {
      accounts: async () => ['tags', 'immich-tags'].map((id) => ({ credentialId: id, connected: true, origin: 'http://x' })),
      fetch: async (c, url, o) => { sent.push(`${o.method} ${url}`); return { status: 200, body: JSON.stringify(c === 'tags' ? { tags: [{ id: 'a', name: 'Plage', color: '#000' }] } : [{ id: 'T1', value: 'Plage', success: true }]) }; },
    },
  };
  const node = document.body.appendChild(document.createElement('div'));
  const root = createRoot(node);
  await act(async () => root.render(h(TagsNav, { api, go: () => {}, route: { kind: 'photos' }, refresh: '' })));
  await act(async () => {});
  const tag = node.querySelector('[data-testid="tags-list"] button');
  expect(tag.textContent).toBe('Plage');
  const drop = new Event('drop', { bubbles: true, cancelable: true });
  drop.dataTransfer = { types: ['application/x-konbi-photos'], getData: () => '["p1"]' };
  await act(async () => { tag.dispatchEvent(drop); });
  expect(sent).toContain('PUT http://x/api/tags/T1/assets');
  expect(api.toast.success).toHaveBeenCalled();
  act(() => root.unmount());
});
