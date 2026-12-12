import React from 'react';
import { act, render } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';


// konbi: one bar for every app, Vault at the bottom by Settings.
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

beforeEach(() => {
  useUpdateStore.setState({ startPolling: vi.fn() } as never);
  Element.prototype.scrollIntoView = vi.fn();
});
afterEach(() => pages.resetPages());

const add = (id: string, workspace?: string) => act(() => pages.setPluginPages(id, id, [{ id, title: id, ...(workspace ? { workspace: workspace as 'secu' } : {}) }]));
const links = (c: HTMLElement) => Array.from(c.querySelectorAll('[data-plugin-page-link]'), (el) => el.getAttribute('data-plugin-page-link'));

describe('one bar', () => {
  it('lists every app, Vault last at the bottom, and keeps Settings', () => {
    const { container } = render(<NavigationRail collapsed />);
    add('vault', 'secu'); add('news', 'news'); add('chat', 'talk'); add('drive');
    expect(links(container)).toEqual(['news/news', 'chat/chat', 'drive/drive', 'vault/vault']);
    expect(container.querySelector('[data-rail-bottom-page]')?.getAttribute('data-plugin-page-link')).toBe('vault/vault');
    expect(container.querySelector('[data-tour="nav-settings"]')?.getAttribute('href')).toBe('/settings');
  });

  it('has Feed and Chat in a phone\'s bar, the rest and Settings on Home', () => {
    const { container } = render(<NavigationRail orientation="horizontal" />);
    add('vault', 'secu'); add('news', 'news'); add('chat', 'talk');
    expect(links(container)).toEqual(['news/news', 'chat/chat']);
    const home = container.querySelector('[data-rail-home]') as HTMLElement;
    expect(home.getAttribute('href')).toBe('/home');
    expect(container.querySelector('[data-tour="nav-settings"]')).toBe(home);
  });
});
