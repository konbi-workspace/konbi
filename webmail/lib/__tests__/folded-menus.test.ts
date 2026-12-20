import { describe, it, expect, beforeEach } from 'vitest';
import { renderHook, act } from '@testing-library/react';
import { useSettingsStore } from '@/stores/settings-store';
import { readFolded, writeFolded, useFoldedFromAccount, parseFoldedBool, parseFoldedSet } from '@/lib/folded-menus';

// konbi: the side menus' folds follow the account through the synced setting foldedMenus.
describe('folded menus', () => {
  beforeEach(() => {
    localStorage.clear();
    useSettingsStore.setState({ foldedMenus: {} });
  });

  it('reads this browser’s value until the account has one', () => {
    localStorage.setItem('sidebarTagsExpanded', 'false');
    expect(readFolded('sidebarTagsExpanded')).toBe('false');
    useSettingsStore.setState({ foldedMenus: { sidebarTagsExpanded: 'true' } });
    expect(readFolded('sidebarTagsExpanded')).toBe('true');
  });

  it('writes here and with the account', () => {
    writeFolded('expandedTags', '["a"]');
    expect(localStorage.getItem('expandedTags')).toBe('["a"]');
    expect(useSettingsStore.getState().foldedMenus).toEqual({ expandedTags: '["a"]' });
    writeFolded('expandedTags', null);
    expect(localStorage.getItem('expandedTags')).toBeNull();
    expect(useSettingsStore.getState().foldedMenus).toEqual({});
  });

  it('follows a change from another device, not its own', () => {
    const seen: (string | null)[] = [];
    renderHook(() => useFoldedFromAccount('sidebarMoreExpanded', (v) => seen.push(v)));
    act(() => writeFolded('sidebarMoreExpanded', '1'));
    expect(seen).toEqual([]);
    act(() => useSettingsStore.setState({ foldedMenus: { sidebarMoreExpanded: '0' } }));
    expect(seen).toEqual(['0']);
    expect(localStorage.getItem('sidebarMoreExpanded')).toBe('0');
  });

  it('parses what it keeps', () => {
    expect(parseFoldedBool(null, true)).toBe(true);
    expect(parseFoldedBool('false', true)).toBe(false);
    expect(parseFoldedBool('{', false)).toBe(false);
    expect([...parseFoldedSet('["a",1,"b"]')]).toEqual(['a', 'b']);
    expect(parseFoldedSet('x').size).toBe(0);
  });
});
