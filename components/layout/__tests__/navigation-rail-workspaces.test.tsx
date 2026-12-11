import React from 'react';
import { act, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { sidesPresent, workspaceOnScreen } from '@/lib/workspaces';

// konbi: with a page on SECU, the Settings entry becomes the list of sides, Settings in it.
const push = vi.fn();
let path = '/';

vi.mock('../account-switcher', () => ({ AccountSwitcher: () => null }));
vi.mock('@/components/plugins/plugin-slot', () => ({ PluginSlot: () => null }));
vi.mock('@/components/keyboard-shortcuts-modal', () => ({ KeyboardShortcutsModal: () => null }));
vi.mock('@/components/search/search-box', () => ({ SearchBox: () => null }));
vi.mock('@/hooks/use-config', () => ({ useConfig: () => ({ appName: 'Mail' }) }));
vi.mock('@/hooks/use-stalwart-admin', () => ({ useStalwartAdmin: () => false }));
vi.mock('@/i18n/navigation', () => ({
  useRouter: () => ({ push, back: vi.fn(), replace: vi.fn() }),
  usePathname: () => path,
  Link: ({ children, href, ...rest }: { children: React.ReactNode; href: string }) => <a href={href} {...rest}>{children}</a>,
}));

const { NavigationRail } = await import('../navigation-rail');
const pages = await import('@/lib/plugin-sandbox/pages');
const { useUpdateStore } = await import('@/stores/update-store');
const { useWorkspaceStore } = await import('@/stores/workspace-store');

beforeEach(() => {
  useUpdateStore.setState({ startPolling: vi.fn() } as never);
  useWorkspaceStore.setState({ side: 'core' });
  push.mockClear();
  path = '/';
  Element.prototype.scrollIntoView = vi.fn();
});
afterEach(() => pages.resetPages());

const vault = () => act(() => pages.setPluginPages('vault', 'Vault', [{ id: 'vault', title: 'Vault', workspace: 'secu' }]));
const link = (c: HTMLElement) => c.querySelector('[data-plugin-page-link="vault/vault"]');
const choose = (c: HTMLElement, testId: string) => {
  fireEvent.click(c.querySelector('[data-workspace-menu]')!);
  fireEvent.click(screen.getByTestId(testId));
};

describe('sides', () => {
  it('has CORE alone unless something is on SECU, and follows the screen', () => {
    expect(sidesPresent([{}])).toEqual(['core']);
    expect(sidesPresent([{ workspace: 'secu' }])).toEqual(['core', 'secu']);
    expect(workspaceOnScreen('/calendar', undefined)).toBe('core');
    expect(workspaceOnScreen('/apps/vault', { workspace: 'secu' })).toBe('secu');
    expect(workspaceOnScreen('/settings', undefined)).toBeNull();
    expect(() => pages.checkPages([{ id: 'a', title: 'A', workspace: 'x' }])).toThrow(/workspace/);
  });

  it('has a NEWS side, after SECU', () => {
    expect(sidesPresent([{ workspace: 'news' }, { workspace: 'secu' }])).toEqual(['core', 'secu', 'news']);
    expect(workspaceOnScreen('/apps/news', { workspace: 'news' })).toBe('news');
  });
});

describe.each(['vertical', 'horizontal'] as const)('side list (%s)', (orientation) => {
  it('keeps the Settings entry with one side', () => {
    const { container } = render(<NavigationRail orientation={orientation} />);
    expect(container.querySelector('a[href="/settings"]')).not.toBeNull();
    expect(container.querySelector('[data-workspace-menu]')).toBeNull();
  });

  it('opens SECU on its first app, and CORE on Mail', () => {
    vault();
    const { container, rerender } = render(<NavigationRail orientation={orientation} />);
    expect(container.querySelector('a[href="/settings"]')).toBeNull();
    expect(link(container)).toBeNull();

    choose(container, 'workspace-secu');
    expect(push).toHaveBeenLastCalledWith('/apps/vault');

    path = '/apps/vault';
    rerender(<NavigationRail orientation={orientation} />);
    expect(link(container)).not.toBeNull();
    expect(container.querySelector('a[href="/"]')).toBeNull();

    choose(container, 'workspace-core');
    expect(push).toHaveBeenLastCalledWith('/');
  });

  it('reaches Settings from the list', () => {
    vault();
    const { container } = render(<NavigationRail orientation={orientation} />);
    choose(container, 'workspace-settings');
    expect(push).toHaveBeenLastCalledWith('/settings');
  });
});
