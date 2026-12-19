// @vitest-environment jsdom
import { describe, expect, it } from 'vitest';
import { createElement as h } from 'react';
import { render, screen } from '@testing-library/react';
import { slots } from '../src/index.js';
import { setApi } from '../src/lib/host.js';
import { place } from '../src/ui/page.js';

describe('the page Home opens', () => {
  it('draws in its own frame, where activate() never ran', async () => {
    setApi({ i18n: { t: (k) => k }, proxy: { accounts: async () => [] } });
    render(h(slots['app-page'].component, { pageId: 'users' }));
    expect(await screen.findByText('unavailable')).toBeTruthy();
  });
});

describe('the address', () => {
  it('names the view and what is open in it', () => {
    expect(place('')).toEqual({ view: 'people', sel: null });
    expect(place('people/ada.b')).toEqual({ view: 'people', sel: 'ada.b' });
    expect(place('groups/7')).toEqual({ view: 'groups', sel: '7' });
    expect(place('journal')).toEqual({ view: 'journal', sel: null });
  });
});
