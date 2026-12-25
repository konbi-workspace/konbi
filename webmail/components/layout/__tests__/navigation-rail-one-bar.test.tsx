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
const { setIdleGlyph } = await import('@/lib/plugin-sandbox/idle-glyph');
const { useCalendarStore } = await import('@/stores/calendar-store');
const { setMiniPlayer } = await import('@/lib/plugin-sandbox/mini-player');

beforeEach(() => {
  useUpdateStore.setState({ startPolling: vi.fn() } as never);
  Element.prototype.scrollIntoView = vi.fn();
});
afterEach(() => pages.resetPages());

const add = (id: string, workspace?: string) => act(() => pages.setPluginPages(id, id, [{ id, title: id, ...(workspace ? { workspace: workspace as 'secu' } : {}) }]));
const links = (c: HTMLElement) => Array.from(c.querySelectorAll('[data-plugin-page-link]'), (el) => el.getAttribute('data-plugin-page-link'));

describe('one bar', () => {
  it('lists every app, Vault last at the bottom, with Home where Settings was', () => {
    const { container } = render(<NavigationRail collapsed />);
    add('vault', 'secu'); add('news', 'news'); add('chat', 'talk'); add('drive');
    expect(links(container)).toEqual(['news/news', 'chat/chat', 'drive/drive', 'vault/vault']);
    expect(container.querySelector('[data-rail-bottom-page]')?.getAttribute('data-plugin-page-link')).toBe('vault/vault');
    expect(container.querySelector('[data-tour="nav-settings"]')?.getAttribute('href')).toBe('/home');
    expect(container.querySelectorAll('a[href="/home"]')).toHaveLength(1);
    expect(container.querySelector('a[href="/settings"]')).toBeNull();
  });

  it('has Feed and Chat in a phone\'s bar, the rest and Settings on Home', () => {
    const { container } = render(<NavigationRail orientation="horizontal" />);
    add('vault', 'secu'); add('news', 'news'); add('chat', 'talk');
    expect(links(container)).toEqual(['news/news', 'chat/chat']);
    const home = container.querySelector('[data-rail-home]') as HTMLElement;
    expect(home.getAttribute('href')).toBe('/home');
    expect(container.querySelector('[data-tour="nav-settings"]')).toBe(home);
  });

  it('shows the weather in place of Calendar\'s icon on a phone, when it lives in the calendar', () => {
    useCalendarStore.setState({ supportsCalendar: true });
    const { container } = render(<NavigationRail orientation="horizontal" />);
    act(() => pages.setPluginPages('weather', 'Weather', [{ id: 'weather', title: 'Weather', calendar: true }]));
    act(() => setIdleGlyph('weather', { icon: 'sun', text: '12°', title: 'Paris', page: 'weather' }));
    expect(container.querySelectorAll('[data-idle-glyph]')).toHaveLength(1);
    expect(container.querySelector('a[href*="calendar"]')?.textContent).toMatch(/^12°.+/);      // and its name under it
    expect(container.querySelector('[data-rail-home] [data-idle-glyph]')).toBeNull();
    act(() => setIdleGlyph('weather', null));
  });

  it('shows an app opened from Home: above the bell on a computer, on the Home button of a phone', () => {
    path = '/apps/admin/users';
    const open = () => act(() => pages.setPluginPages('admin', 'Users', [{ id: 'users', title: 'Accounts', icon: 'users', admin: true }]));
    const computer = render(<NavigationRail collapsed />);
    open();
    expect(computer.container.querySelector('[data-rail-open-app]')?.getAttribute('aria-label')).toBe('Accounts');
    computer.unmount();
    const phone = render(<NavigationRail orientation="horizontal" />);
    const home = phone.container.querySelector('[data-rail-home]') as HTMLElement;
    expect(home.textContent).toBe('Accounts');
    expect(home.getAttribute('href')).toBe('/home');
    path = '/';
  });

  it('draws what plays on the Home button of a phone when its app is the one open, not twice', () => {
    path = '/apps/podcasts';
    const phone = render(<NavigationRail orientation="horizontal" />);
    act(() => pages.setPluginPages('podcasts', 'Podcasts', [{ id: 'podcasts', title: 'Podcasts', icon: 'headphones', homeOnly: true }]));
    act(() => { setMiniPlayer('podcasts', { page: 'podcasts', path: 'playing', title: 'An episode', playing: true }); });
    const home = phone.container.querySelector('[data-rail-home]') as HTMLElement;
    expect(home.querySelector('[data-player-bars]')).not.toBeNull();
    expect(home.textContent).toBe('Podcasts');
    expect(phone.container.querySelector('[data-testid="mini-player"]')).toBeNull();
    act(() => { setMiniPlayer('podcasts', null); });
    path = '/';
  });

  it('adds nothing for an app the bar already has', () => {
    path = '/apps/news';
    const { container } = render(<NavigationRail collapsed />);
    add('news', 'news');
    expect(container.querySelector('[data-rail-open-app]')).toBeNull();
    path = '/';
  });
});
