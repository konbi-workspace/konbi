import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';

let pathname = '/apps/chat/meetings';
vi.mock('next/navigation', () => ({ usePathname: () => pathname }));

import { contentArea, MeetingWindow } from '../meeting-window';
import { useMeetingStore } from '@/stores/meeting-store';

const labels = { copy: 'Copy', copied: 'Copied', minimize: 'Minimize', expand: 'Expand', leave: 'Leave' };
const open = () => act(() => useMeetingStore.getState().open({ url: 'https://meet.example.com/a', invite: 'https://meet.example.com/a', title: 'Team', labels }));
const place = (el: Element, r: Partial<DOMRect>) => { el.getBoundingClientRect = () => ({ left: 0, top: 0, right: 0, bottom: 0, width: 1, ...r }) as DOMRect; };

afterEach(() => { cleanup(); document.body.innerHTML = ''; useMeetingStore.getState().leave(); pathname = '/apps/chat/meetings'; });

describe('MeetingWindow', () => {
  it('leaves the top bar and the rail free', () => {
    document.body.innerHTML = '<header data-mv-topbar></header><nav data-app-rail="vertical"></nav>';
    place(document.querySelector('header')!, { bottom: 64, width: 800 });
    place(document.querySelector('nav')!, { left: 0, right: 56 });
    expect(contentArea()).toEqual({ top: 64, left: 56, right: 0, bottom: 0 });
  });

  it('leaves the list of the page it was opened from in sight, if there is room', () => {
    document.body.innerHTML = '<div data-plugin-page="chat/chat"></div>';
    const page = document.querySelector('div')!;
    const beside = { frame: 'chat/chat', width: 340 };
    place(page, { left: 56, top: 64, right: 1024, bottom: 768, width: 968 });
    expect(contentArea(document, beside)).toEqual({ top: 64, left: 396, right: 0, bottom: 0 });
    place(page, { left: 0, top: 64, right: 390, bottom: 768, width: 390 });
    expect(contentArea(document, beside).left).toBe(0);
  });

  it('moves to the corner when another page is asked for, keeping the same frame', () => {
    const view = render(<MeetingWindow />);
    open();
    const frame = screen.getByTitle('Team');
    pathname = '/calendar';
    view.rerender(<MeetingWindow />);
    expect(useMeetingStore.getState().minimized).toBe(true);
    expect(screen.getByTitle('Team')).toBe(frame);
  });

  it('moves to the corner on a press in the rail', () => {
    document.body.innerHTML = '<nav data-app-rail="vertical"><button>Mail</button></nav>';
    render(<MeetingWindow />);
    open();
    fireEvent.click(document.querySelector('nav button')!);
    expect(useMeetingStore.getState().minimized).toBe(true);
  });
});
