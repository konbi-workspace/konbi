import { afterEach, describe, expect, it, vi } from 'vitest';
import { clearPhoneHeader, phoneHeader, pressPhoneHeader, pressPhoneMenu, setPhoneHeader } from '../phone-header';

const screen = (phone: boolean) => vi.stubGlobal('window', { self: 1, top: 1, matchMedia: () => ({ matches: phone }) });

describe('the phone header a page asks for', () => {
  afterEach(() => { clearPhoneHeader(); vi.unstubAllGlobals(); });
  it('is taken on a phone only, and counts the presses of its menu button', () => {
    screen(false);
    expect(setPhoneHeader('p', { title: 'Photos' })).toBe(false);
    screen(true);
    expect(setPhoneHeader('p', { title: 'Trash', note: '3' })).toBe(true);
    pressPhoneMenu('p');
    expect(setPhoneHeader('p', { title: 'Albums' })).toBe(true);
    expect(phoneHeader('p')).toEqual({ title: 'Albums', note: '', lead: 'menu', scroll: false, buttons: [], items: [], menu: 1, press: { n: 0, id: '' } });
    setPhoneHeader('p', { title: 'Song', lead: 'back', scroll: true, items: [{ id: 'status', label: 'Set as status' }, { nope: 1 }] });
    pressPhoneHeader('p', 'status');
    expect(phoneHeader('p')).toMatchObject({ lead: 'back', scroll: true, items: [{ id: 'status' }], press: { n: 1, id: 'status' } });
    setPhoneHeader('p', null);
    expect(phoneHeader('p')).toBeNull();
  });
});
