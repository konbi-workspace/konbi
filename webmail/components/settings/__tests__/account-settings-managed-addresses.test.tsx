import { render, screen } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { AccountSettings } from '../account-settings';
import { useAccountStore } from '@/stores/account-store';
import { useAuthStore } from '@/stores/auth-store';

// konbi: where a directory holds the accounts, Settings > Account has no "Email addresses"
// section; signatures are in Composing, and what an organisation signature asks for still shows.

const config = { accountManagementUrl: '', accountManagementLabel: '', managedAccounts: false };

vi.mock('next-intl', () => {
  const t = (key: string) => key;
  return { useTranslations: () => t, useLocale: () => 'en' };
});
vi.mock('@/hooks/use-config', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@/hooks/use-config')>()),
  useConfig: () => config,
}));
vi.mock('@/lib/stalwart/principal', () => ({ fetchPrincipalDisplayName: vi.fn(async () => '') }));
vi.mock('../identity-settings', () => ({ EmailAddressesSection: () => <div>ADDRESSES</div> }));
vi.mock('../signature-details-section', () => ({ SignatureDetailsSection: () => <div>DETAILS</div> }));
vi.mock('@/components/plugins/plugin-iframe-slot', () => ({ PluginIframeSlot: () => null }));
vi.mock('../layout-settings', () => ({ MultipleAccountsSection: () => null }));
vi.mock('../sign-out-row', () => ({ SignOutRow: () => null }));
vi.mock('../account-archive-settings', () => ({ AccountArchiveSettings: () => null }));
vi.mock('../your-name-row', () => ({ YourNameRow: () => null }));

beforeEach(() => {
  useAccountStore.setState({ accounts: [], activeAccountId: 'a', defaultAccountId: 'a' });
  useAuthStore.setState({
    username: 'sam@x.test', serverUrl: 'https://mail.x.test', isDemoMode: false, authMode: 'oauth',
    client: { getSharedAccounts: () => [] } as never, activeAccountId: 'a', identities: [], primaryIdentity: null,
  } as never);
});

describe('Account: email addresses where the directory holds the accounts', () => {
  it('shows the section otherwise', () => {
    config.managedAccounts = false;
    render(<AccountSettings />);
    expect(screen.getByText('ADDRESSES')).toBeInTheDocument();
  });

  it('leaves it out, keeping the organisation signature details', () => {
    config.managedAccounts = true;
    render(<AccountSettings />);
    expect(screen.queryByText('ADDRESSES')).toBeNull();
    expect(screen.getByText('DETAILS')).toBeInTheDocument();
  });
});
