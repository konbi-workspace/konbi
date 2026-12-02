import { fireEvent, render, screen } from '@testing-library/react';
import { describe, it, expect, vi } from 'vitest';
import { CalendarToolbar } from '../calendar-toolbar';
import type { Calendar } from '@/lib/jmap/types';

// The phone day view's title was cut to "Th…": the long date beside the
// menu, the back arrow, both chevrons, Today and the header buttons.

// The ⋮ is the shell's; its entries are drawn here as if it were open.
vi.mock('@/components/layout/phone-header-actions', () => ({
  PhoneHeaderActions: ({ menuItems }: { menuItems?: (close: () => void) => React.ReactNode }) => <>{menuItems?.(() => {})}</>,
}));

function renderToolbar(overrides: Partial<React.ComponentProps<typeof CalendarToolbar>> = {}) {
  render(
    <CalendarToolbar
      selectedDate={new Date(2026, 9, 28)}
      viewMode="day"
      onPrev={vi.fn()}
      onNext={vi.fn()}
      onToday={vi.fn()}
      onViewModeChange={vi.fn()}
      onCreateEvent={vi.fn()}
      isMobile
      onMenuClick={vi.fn()}
      {...overrides}
    />,
  );
}

describe('phone toolbar in the day view', () => {
  it('names the day short, with the full date as its tooltip', () => {
    renderToolbar();
    const title = screen.getByText('Oct 28');
    expect(title).toHaveAttribute('title', 'Wednesday, October 28, 2026');
  });

  it('puts the way back to the month in the menu button\'s place', () => {
    renderToolbar({ onNavigateBack: vi.fn() });
    expect(screen.getByRole('button', { name: 'back_to_month' })).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'nav_open_menu' })).toBeNull();
  });

  it('keeps the menu when there is no way back', () => {
    renderToolbar();
    expect(screen.getByRole('button', { name: 'nav_open_menu' })).toBeInTheDocument();
  });
});

// The header is one row, as in the other apps (it was a title line, a row of
// buttons and a row of view pills).
describe('the one-row phone header', () => {
  it('changes the view from a menu under the date', () => {
    const onViewModeChange = vi.fn();
    renderToolbar({ viewMode: 'month', onViewModeChange });
    const title = screen.getByTestId('calendar-view-menu');
    expect(title).toHaveTextContent('Oct 2026');
    expect(screen.queryByRole('button', { name: 'views.week' })).toBeNull();
    fireEvent.click(title, { detail: 0 });
    fireEvent.click(screen.getByRole('menuitemradio', { name: 'views.week' }));
    expect(onViewModeChange).toHaveBeenCalledWith('week');
  });

  it('keeps Today in the row and the arrows out of it', () => {
    const onToday = vi.fn();
    renderToolbar({ onToday, onOpenSearch: vi.fn() });
    fireEvent.click(screen.getByRole('button', { name: 'views.today' }));
    expect(onToday).toHaveBeenCalled();
    expect(screen.getByRole('button', { name: 'search.title' })).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'nav_prev' })).toBeNull();
  });

  it('shows a name without a menu, and no Today, where there are no views', () => {
    renderToolbar({ title: 'Tasks', showViewSwitcher: false, viewMode: 'tasks' });
    expect(screen.getByText('Tasks')).toBeInTheDocument();
    expect(screen.queryByTestId('calendar-view-menu')).toBeNull();
    expect(screen.queryByRole('button', { name: 'views.today' })).toBeNull();
  });
});

describe('the phone header\'s menu entries', () => {
  it('steps through the dates and opens the calendar list', () => {
    const onPrev = vi.fn();
    const onNext = vi.fn();
    const onToggleVisibility = vi.fn();
    renderToolbar({
      onPrev, onNext, onToggleVisibility,
      calendars: [{ id: 'c1', name: 'Work' } as Calendar],
      selectedCalendarIds: ['c1'],
    });
    fireEvent.click(screen.getByRole('menuitem', { name: 'nav_prev' }));
    fireEvent.click(screen.getByRole('menuitem', { name: 'nav_next' }));
    expect(onPrev).toHaveBeenCalled();
    expect(onNext).toHaveBeenCalled();
    fireEvent.click(screen.getByRole('menuitem', { name: 'my_calendars' }));
    fireEvent.click(screen.getByRole('button', { name: 'Work' }));
    expect(onToggleVisibility).toHaveBeenCalledWith('c1');
  });
});
