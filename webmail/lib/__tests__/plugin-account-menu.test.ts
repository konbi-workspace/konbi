import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  allAccountMenus, checkAccountMenu, clearAccountMenu, pressAccountMenu, resetAccountMenus,
  setAccountMenu, setAccountMenuDispatcher, subscribeAccountMenus,
} from '@/lib/plugin-sandbox/account-menu';

// konbi: api.ui.setAccountMenu, a plugin's entries in the account menu.

const menu = { title: 'Chat status', items: [{ id: 'away', label: 'Away', dot: 'away' as const, checked: false }] };

describe('plugin account menu', () => {
  afterEach(() => resetAccountMenus());

  it('keeps the known parts only', () => {
    expect(checkAccountMenu({ ...menu, extra: 1, presence: { dot: 'online', label: 'Chat: Online', more: 2 }, items: [{ id: 'a', label: ' A ', onClick: 'x', disabled: false }] }))
      .toEqual({ title: 'Chat status', presence: { dot: 'online', label: 'Chat: Online' }, items: [{ id: 'a', label: 'A' }] });
    expect(checkAccountMenu(null)).toBeNull();
  });

  it('refuses what it cannot draw', () => {
    const bad: unknown[] = [
      'x', {}, { items: [] }, { items: Array.from({ length: 11 }, (_, i) => ({ id: `i${i}`, label: 'x' })) },
      { items: [{ id: 'A B', label: 'x' }] }, { items: [{ id: 'a', label: '' }] }, { items: [{ id: 'a', label: 'x'.repeat(121) }] },
      { items: [{ id: 'a', label: 'x' }, { id: 'a', label: 'y' }] }, { items: [{ id: 'a', label: 'x', dot: 'red' }] },
      { items: [{ id: 'a', label: 'x', icon: '<svg>' }] }, { ...menu, presence: { dot: 'online' } },
    ];
    for (const value of bad) expect(() => checkAccountMenu(value)).toThrow();
  });

  it('holds one menu per plugin, in a snapshot that changes only with it', () => {
    const listener = vi.fn();
    const stop = subscribeAccountMenus(listener);
    setAccountMenu('b', menu); setAccountMenu('a', menu); setAccountMenu('b', menu);
    expect(allAccountMenus().map((m) => m.pluginId)).toEqual(['a', 'b']);
    expect(allAccountMenus()).toBe(allAccountMenus());
    clearAccountMenu('a'); clearAccountMenu('a');
    expect(listener).toHaveBeenCalledTimes(4);
    stop();
  });

  it('passes on a press of an entry it shows, and no other', async () => {
    const heard = vi.fn(async () => {});
    setAccountMenuDispatcher(heard);
    setAccountMenu('chat', { items: [{ id: 'a', label: 'A' }, { id: 'b', label: 'B', disabled: true }] });
    await pressAccountMenu('chat', 'a');
    await pressAccountMenu('chat', 'b');
    await pressAccountMenu('chat', 'c');
    await pressAccountMenu('other', 'a');
    expect(heard.mock.calls).toEqual([['chat', 'a']]);
  });
});
