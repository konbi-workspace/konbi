// @vitest-environment jsdom
import { createElement as h } from 'react';
import { cleanup, render, waitFor } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';

const asked = [];
vi.mock('../src/lib/host.js', () => ({ getApi: () => ({ ui: { setPhoneHeader: async (v) => { asked.push(v); return !!v; } } }) }));
const { ShellBar, resetShellHeader, useShellEvents, useShellExtras } = await import('../src/lib/shell-header.js');

afterEach(() => { cleanup(); resetShellHeader(); asked.length = 0; });

describe('one header on a phone', () => {
  it('takes a bar’s title, buttons and menus, keeps the rest, and answers the presses', async () => {
    const done = [];
    const Button = () => null;
    const Menu = () => null;
    function Piece() { useShellExtras(h(Button, { icon: 'pin', label: 'Pins', onClick: () => done.push('pin') })); return null; }
    function Page({ press, menu }) {
      useShellEvents(press, menu);
      return h(ShellBar, { title: 'Room', lead: 'menu', extras: true, onMenu: () => done.push('menu'), bar: 'header', keepStyle: { display: 'contents' },
        actions: [h(Button, { icon: 'search', label: 'Search', onClick: () => done.push('search') }), h(Menu, { items: [{ icon: 'x', label: 'Leave', onSelect: () => done.push('leave') }] }), h('input', { 'aria-label': 'kept' }), h(Piece)] }, 'own bar');
    }
    const view = render(h(Page, {}));
    await waitFor(() => expect(view.container.querySelector('header')).toBeNull());
    expect(view.getByLabelText('kept')).toBeTruthy();
    await waitFor(() => expect(asked.at(-1)).toMatchObject({ title: 'Room', lead: 'menu', buttons: [{ label: 'Search' }, { label: 'Pins' }], items: [{ label: 'Leave' }] }));
    view.rerender(h(Page, { menu: 1 }));
    view.rerender(h(Page, { menu: 1, press: { n: 1, id: 'b0' } }));
    view.rerender(h(Page, { menu: 1, press: { n: 2, id: 'i0' } }));
    expect(done).toEqual(['menu', 'search', 'leave']);
    view.unmount();
    await waitFor(() => expect(asked.at(-1)).toBeNull());
  });
});
