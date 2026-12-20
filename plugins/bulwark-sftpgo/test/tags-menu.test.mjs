// @vitest-environment jsdom
import React from 'react';
import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';

const applied = [];
const carried = { 'a.txt': ['c1'], 'b.txt': [] };
vi.mock('../src/lib/projects.js', () => ({
  projectsClient: async () => ({
    tagsIn: async () => ({ items: carried }),
    applyTags: async (body) => { applied.push(body); if (body.add) for (const p of body.paths) carried[p.slice(1)] = body.add; return {}; },
  }),
}));
const { TagsMenu } = await import('../src/ui/tags-menu.js');

afterEach(cleanup);

describe('the Tags button', () => {
  it('half ticks what only some carry, gives it to all, and says so on closing', async () => {
    const changed = vi.fn();
    render(React.createElement(TagsMenu, {
      api: { i18n: { t: (k) => k }, toast: { error: () => {} } },
      all: { available: true, tags: [{ id: 'c1', name: 'Client', color: '#000' }], groups: [] },
      items: [{ path: '/a.txt' }, { path: '/b.txt' }], changed, onNew: () => {},
    }));
    fireEvent.click(screen.getByRole('button', { name: 'labels.button' }));
    const box = () => screen.getByRole('menuitemcheckbox', { name: 'Client' });
    await waitFor(() => expect(box().getAttribute('aria-checked')).toBe('mixed'));
    await act(async () => { fireEvent.click(box()); });
    await waitFor(() => expect(box().getAttribute('aria-checked')).toBe('true'));
    expect(applied).toEqual([{ paths: ['/a.txt', '/b.txt'], add: ['c1'] }]);
    expect(changed).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole('button', { name: 'labels.button' }));
    expect(changed).toHaveBeenCalledTimes(1);
  });
});
