// @vitest-environment jsdom
// Bullets (SPEC F45): the Bullets folder opens as a notebook, SilverBullet, which the webmail
// lays over the view (ui.showFrame); "Files" shows the folder as files.
import { afterEach, describe, expect, it } from 'vitest';
import { createElement as h } from 'react';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { fakeApi } from '../test-utils/fake-api.mjs';
import { setApi } from '../src/lib/host.js';
import { BulletsView, bulletsAddress } from '../src/ui/bullets-view.js';
import { BULLETS_PATH, SECTIONS, pagePath, parseRoute } from '../src/lib/routes.js';
import manifest from '../manifest.json' with { type: 'json' };

afterEach(cleanup);

function view({ config = { bulletsUrl: 'https://bullets.example.org' }, showFrame = true, covered = false, onFiles = () => {} } = {}) {
  const calls = [];
  const api = fakeApi({ handlers: {} });
  const texts = manifest.locales.en;
  api.i18n = { ...(api.i18n || {}), t: (key) => String(texts[key] ?? key), getLocale: () => 'en' };
  api.ui = { ...(api.ui || {}), openExternalUrl: async (url) => { calls.push(['open', url]); } };
  if (showFrame) {
    api.ui.showFrame = async (o) => { calls.push(['show', o]); return true; };
    api.ui.hideFrame = async () => { calls.push(['hide']); return true; };
  }
  setApi(api);
  const out = render(h(BulletsView, { api, config, lead: null, covered, onFiles }));
  return { ...out, calls, api };
}

describe('Bullets routes', () => {
  it('the top Bullets folder is the notebook; its files have a route of their own', () => {
    expect(parseRoute('Bullets')).toEqual({ kind: 'bullets', target: BULLETS_PATH });
    expect(parseRoute(SECTIONS.bulletsFiles)).toEqual({ kind: 'files', target: BULLETS_PATH, plain: true });
    expect(parseRoute('Bullets/Journal')).toEqual({ kind: 'files', target: '/Bullets/Journal' });
    expect(parseRoute('Work/Bullets')).toEqual({ kind: 'files', target: '/Work/Bullets' });
    expect(pagePath(BULLETS_PATH)).toBe('Bullets');
  });

  it('takes an https address only', () => {
    expect(bulletsAddress({ bulletsUrl: 'https://bullets.example.org/x' })).toBe('https://bullets.example.org/');
    expect(bulletsAddress({ bulletsUrl: 'http://bullets.example.org' })).toBe('');
    expect(bulletsAddress({})).toBe('');
  });
});

describe('the Bullets view', () => {
  it('asks the webmail to show SilverBullet over its area, and to hide it when it goes', async () => {
    const { calls, unmount } = view();
    await waitFor(() => expect(calls.some((c) => c[0] === 'show')).toBe(true));
    const shown = calls.find((c) => c[0] === 'show')[1];
    expect(shown.url).toBe('https://bullets.example.org/');
    expect(Object.keys(shown.rect).sort()).toEqual(['height', 'left', 'top', 'width']);
    expect(screen.getByTestId('bullets-area')).toBeTruthy();
    unmount();
    expect(calls.at(-1)).toEqual(['hide']);
  });

  it('hides it while the phone menu covers the page', async () => {
    const { calls } = view({ covered: true });
    await waitFor(() => expect(calls).toContainEqual(['hide']));
    expect(calls.some((c) => c[0] === 'show')).toBe(false);
  });

  it('"Files" shows the folder as files', () => {
    let files = 0;
    view({ onFiles: () => { files++; } });
    fireEvent.click(screen.getAllByText('Files')[0]);
    expect(files).toBe(1);
  });

  it('an older webmail: a link to open it in a tab instead', async () => {
    const { calls } = view({ showFrame: false });
    expect(screen.getByText(manifest.locales.en['bullets.olderWebmail'], { exact: false })).toBeTruthy();
    fireEvent.click(screen.getByText('Open in a new tab'));
    await waitFor(() => expect(calls).toContainEqual(['open', 'https://bullets.example.org/']));
  });

  it('no server: says so', () => {
    view({ config: {} });
    expect(screen.getByText(manifest.locales.en['bullets.noServer'])).toBeTruthy();
  });
});
