import React from 'react';
import { fireEvent, render } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';

vi.mock('next-intl', () => ({ useTranslations: () => (key: string) => key }));
vi.mock('@/components/plugins/plugin-iframe-slot', () => ({ PluginIframeSlot: ({ pluginId }: { pluginId: string }) => <div data-frame={pluginId} /> }));

const { CalendarPageEntries, CalendarPluginPage } = await import('../calendar-plugin-page');
const { checkPages, resetPages, setPluginPages } = await import('@/lib/plugin-sandbox/pages');
const { useCalendarPages, usePluginPages } = await import('@/hooks/use-plugin-pages');

const page = { id: 'booking', title: 'Rendez-vous', calendar: true, pluginId: 'booking', pluginName: 'Appointments' };

describe('a plugin page inside the calendar', () => {
  it('is kept out of the bars and Home, and listed for the calendar', () => {
    resetPages();
    setPluginPages('booking', 'Appointments', checkPages([{ id: 'booking', title: 'R', calendar: true }]));
    setPluginPages('drive', 'Drive', checkPages([{ id: 'drive', title: 'Drive' }]));
    let seen: string[][] = [];
    function Probe() { seen = [usePluginPages(), useCalendarPages()].map((list) => list.map((p) => p.id)); return null; }
    render(<Probe />);
    expect(seen).toEqual([['drive'], ['booking']]);
    expect(() => checkPages([{ id: 'a', title: 'a', calendar: 'yes' }])).toThrow();
    resetPages();
  });

  it('opens from the sidebar and leads back', () => {
    const open = vi.fn(), back = vi.fn();
    const { container, getByText } = render(<><CalendarPageEntries pages={[page]} openKey={null} onOpen={open} /><CalendarPluginPage page={page} onBack={back} /></>);
    fireEvent.click(getByText('Rendez-vous'));
    expect(open).toHaveBeenCalledWith('booking/booking');
    fireEvent.click(getByText('calendar'));
    expect(back).toHaveBeenCalled();
    expect(container.querySelector('[data-frame="booking"]')).toBeTruthy();
  });
});
