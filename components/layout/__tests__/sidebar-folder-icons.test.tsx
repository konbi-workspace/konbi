import { render, screen } from '@testing-library/react';
import { describe, it, expect, beforeEach, vi } from 'vitest';
import type { Mailbox } from '@/lib/jmap/types';

// #1235: the folder icon follows the JMAP role, not the name. A user folder
// called "Spamhaus" used to get the spam icon because its name contains "spam".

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
vi.mock('../account-switcher', () => ({ AccountSwitcher: () => null }));

const { Sidebar } = await import('../sidebar');
const { useSettingsStore } = await import('@/stores/settings-store');
const { useUIStore } = await import('@/stores/ui-store');

function mailbox(id: string, name: string, role: string | null = null): Mailbox {
  return {
    id, name, role, parentId: null, totalEmails: 0, unreadEmails: 0, myRights: { mayAddItems: true },
  } as unknown as Mailbox;
}

function iconOf(id: string): string {
  const row = document.querySelector(`[data-mailbox-id="${id}"]`);
  return row?.querySelector('svg')?.getAttribute('class') ?? '';
}

describe('Sidebar folder icons (#1235)', () => {
  beforeEach(() => {
    useSettingsStore.setState({ hideAccountSwitcher: true } as never);
    useUIStore.setState({ sidebarCollapsed: false } as never);
  });

  it('gives user folders that merely contain a system name the plain folder icon', () => {
    // Under a folder: the first level has no icons (konbi, 2026-12-14).
    render(
      <Sidebar
        mailboxes={[
          mailbox('inbox', 'Inbox', 'inbox'),
          mailbox('work', 'Work'),
          { ...mailbox('spamhaus', 'Spamhaus'), parentId: 'work' } as Mailbox,
          { ...mailbox('consent', 'Consent forms'), parentId: 'work' } as Mailbox,
        ]}
        selectedMailbox="inbox"
      />,
    );

    expect(iconOf('spamhaus')).toContain('tabler-icon-folder');
    expect(iconOf('spamhaus')).not.toContain('tabler-icon-ban');
    expect(iconOf('consent')).toContain('tabler-icon-folder');
  });

  it('gives the junk folder the spam icon by its role, whatever it is called', () => {
    // The open menu's first level is words only (konbi, 2026-12-14): the role
    // icons show in the folded menu, where they are all there is.
    useUIStore.setState({ sidebarCollapsed: true } as never);
    render(
      <Sidebar
        mailboxes={[mailbox('inbox', 'Inbox', 'inbox'), mailbox('junk', 'Unerwünscht', 'junk')]}
        selectedMailbox="inbox"
      />,
    );

    expect(iconOf('junk')).toContain('tabler-icon-ban');
  });

  it('draws the open menu\'s first level with words only, the folders under it keep their icons', () => {
    render(
      <Sidebar
        mailboxes={[mailbox('inbox', 'Inbox', 'inbox'), mailbox('junk', 'Junk', 'junk'), mailbox('projects', 'Projects'), { ...mailbox('q1', 'Q1'), parentId: 'projects' } as Mailbox]}
        selectedMailbox="inbox"
      />,
    );

    expect(iconOf('inbox')).toBe('');
    expect(iconOf('junk')).toBe('');
    expect(document.querySelector('[data-mailbox-id="projects"] .tabler-icon-folder')).toBeNull();
    expect(iconOf('q1')).toContain('tabler-icon-folder');
  });
});
