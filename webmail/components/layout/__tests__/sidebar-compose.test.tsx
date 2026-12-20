import { render, screen, fireEvent } from '@testing-library/react';
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import type { Mailbox } from '@/lib/jmap/types';

// konbi: the folder sidebar's header is the app's name and "+" for a new
// message, as Contacts and the plugin apps head their menus. Accounts switch
// from the app rail. "+" is the default composePlacement ('sidebar').


vi.mock('@/components/plugins/plugin-slot', () => ({ PluginSlot: () => null }));
vi.mock('@/components/tour/tour-provider', () => ({
  useTour: () => ({ startTour: vi.fn(), resetTourCompletion: vi.fn(), activeTour: null, endTour: vi.fn(), registerStep: vi.fn() }),
}));
vi.mock('@/contexts/drag-drop-context', () => ({
  useDragDropContext: () => ({ isDragging: false }),
}));
vi.mock('@/hooks/use-mailbox-drop', () => ({
  useMailboxDrop: () => ({ dropHandlers: {}, isValidDropTarget: false, isInvalidDropTarget: false }),
}));
vi.mock('@/hooks/use-tag-drop', () => ({
  useTagDrop: () => ({ dropHandlers: {}, isValidDropTarget: false }),
}));

const { Sidebar } = await import('../sidebar');
const { useSettingsStore } = await import('@/stores/settings-store');
const { useUIStore } = await import('@/stores/ui-store');

const mailboxes = [
  { id: 'inbox', name: 'Inbox', role: 'inbox', parentId: null, totalEmails: 9, unreadEmails: 4, sortOrder: 0, myRights: { mayAddItems: true } },
] as unknown as Mailbox[];

const realMatchMedia = window.matchMedia;
function narrowWindow(narrow: boolean) {
  window.matchMedia = ((query: string) => ({
    matches: narrow && query === '(width < 37.5rem)',
    media: query,
    onchange: null,
    addListener: () => {},
    removeListener: () => {},
    addEventListener: () => {},
    removeEventListener: () => {},
    dispatchEvent: () => false,
  })) as typeof window.matchMedia;
}

const entry = (id: string, email: string) => ({ id, label: email, serverUrl: 'https://mail.example.org', username: email, email, authMode: 'basic', cookieSlot: 0, rememberMe: true, displayName: '', avatarColor: '#000', lastLoginAt: 0, isConnected: true, hasError: false, isDefault: false });

describe('folder sidebar header', () => {
  beforeEach(() => {
    useSettingsStore.setState({
      interfaceLayout: 'default',
      enableUnifiedMailbox: false,
      composePlacement: useSettingsStore.getInitialState().composePlacement,
    } as never);
    useUIStore.setState({ sidebarCollapsed: false, isCompact: false, compactSidebarExpanded: false } as never);
    narrowWindow(false);
  });
  afterEach(() => {
    window.matchMedia = realMatchMedia;
  });

  it('is the title and "+" for a new message, and nothing else', () => {
    const onCompose = vi.fn();
    const { container } = render(<Sidebar mailboxes={mailboxes} selectedMailbox="inbox" onCompose={onCompose} />);
    const head = container.querySelector<HTMLElement>('[data-sidebar-head]')!;
    expect(head).toHaveTextContent(/^mail$/);
    const compose = screen.getByRole('button', { name: 'compose' });
    expect(head).toContainElement(compose);
    expect(compose).toHaveAttribute('data-tour', 'compose-button');
    expect(screen.queryByTestId('account-switcher')).toBeNull();
    // A full desktop's open column has no fold button (the X is a phone's).
    expect(screen.queryByTestId('sidebar-collapse')).toBeNull();
    fireEvent.click(compose);
    expect(onCompose).toHaveBeenCalledTimes(1);
  });

  it('keeps "+" and the expand button when the sidebar is collapsed', () => {
    useUIStore.setState({ sidebarCollapsed: true } as never);
    const onCompose = vi.fn();
    render(<Sidebar mailboxes={mailboxes} selectedMailbox="inbox" onCompose={onCompose} />);
    expect(screen.getByTestId('sidebar-collapse')).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'compose' }));
    expect(onCompose).toHaveBeenCalledTimes(1);
  });

  it('has "+" in the phone drawer too, where the tour points at the round button instead', () => {
    narrowWindow(true);
    const onCompose = vi.fn();
    render(<Sidebar mailboxes={mailboxes} selectedMailbox="inbox" onCompose={onCompose} />);
    const compose = screen.getByRole('button', { name: 'compose' });
    expect(compose).not.toHaveAttribute('data-tour');
    fireEvent.click(compose);
    expect(onCompose).toHaveBeenCalledTimes(1);
  });

  it.each(['floating', 'rail'])('leaves "+" out on a desktop with Compose set to %s', (composePlacement) => {
    useSettingsStore.setState({ composePlacement } as never);
    render(<Sidebar mailboxes={mailboxes} selectedMailbox="inbox" onCompose={vi.fn()} />);
    expect(screen.queryByRole('button', { name: 'compose' })).toBeNull();
    useUIStore.setState({ sidebarCollapsed: true } as never);
    expect(screen.queryByRole('button', { name: 'compose' })).toBeNull();
  });

  it('names the account the folders belong to under the title when several are signed in, and only then', async () => {
    const { useAccountStore } = await import('@/stores/account-store');
    const { useAuthStore } = await import('@/stores/auth-store');
    useAuthStore.setState({ activeAccountId: 'b' } as never);
    useAccountStore.setState({ accounts: [entry('a', 'ann@example.org'), entry('b', 'bob@example.org')] } as never);
    const { unmount } = render(<Sidebar mailboxes={mailboxes} selectedMailbox="inbox" onCompose={vi.fn()} />);
    expect(screen.getByTestId('account-scope')).toHaveTextContent('bob@example.org');
    unmount();
    useAccountStore.setState({ accounts: [entry('b', 'bob@example.org')] } as never);
    render(<Sidebar mailboxes={mailboxes} selectedMailbox="inbox" onCompose={vi.fn()} />);
    expect(screen.queryByTestId('account-scope')).toBeNull();
    useAccountStore.setState({ accounts: [] } as never);
  });
});
