import { act, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { resetAccountMenus, setAccountMenu, setAccountMenuDispatcher } from '@/lib/plugin-sandbox/account-menu';

// konbi: what a plugin adds to the account menu, and the dot on the avatar.

const { AccountSwitcher } = await import('../account-switcher');
const { useAccountStore } = await import('@/stores/account-store');
const { useAuthStore } = await import('@/stores/auth-store');
const { useSettingsStore } = await import('@/stores/settings-store');

describe('AccountSwitcher app entries', () => {
  beforeEach(() => {
    useAccountStore.setState({ accounts: [{ id: 'work', label: 'work@example.com', email: 'work@example.com', username: 'work@example.com', displayName: 'Robin', serverUrl: 'https://mail.example.com', avatarColor: '#336699', cookieSlot: 0, isConnected: true, isDefault: true }] } as never);
    useAuthStore.setState({ activeAccountId: 'work' } as never);
    useSettingsStore.setState({ interfaceLayout: 'default' } as never);
  });
  afterEach(() => resetAccountMenus());

  it('shows nothing of its own without a plugin', () => {
    render(<AccountSwitcher variant="rail" />);
    expect(screen.queryByTestId('account-presence')).not.toBeInTheDocument();
  });

  it('shows the entries and the dot, passes a press on and closes', () => {
    const heard = vi.fn(async () => {});
    setAccountMenuDispatcher(heard);
    render(<AccountSwitcher variant="rail" />);
    act(() => setAccountMenu('chat', { title: 'Chat status', presence: { dot: 'away', label: 'Chat: Away' }, items: [
      { id: 'online', label: 'Online', dot: 'online', checked: false }, { id: 'away', label: 'Away', dot: 'away', checked: true },
    ] }));
    expect(screen.getByTestId('account-presence')).toHaveAttribute('data-dot', 'away');
    fireEvent.click(screen.getByTestId('account-switcher'));
    expect(screen.getByRole('menuitemradio', { name: /Away/ })).toHaveAttribute('aria-checked', 'true');
    fireEvent.click(screen.getByRole('menuitemradio', { name: /Online/ }));
    expect(heard).toHaveBeenCalledWith('chat', 'online');
    expect(screen.queryByRole('menu')).not.toBeInTheDocument();
  });
});
