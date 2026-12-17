// @vitest-environment jsdom
// Sign in the PDF reader (SPEC F46): Sign asks for the signature, the viewer frame is told to
// show it, Sign a copy asks the frame where it is and hands that spot to onSign.
import { afterEach, describe, expect, it } from 'vitest';
import { createElement as h, useRef } from 'react';
import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { fakeApi } from '../test-utils/fake-api.mjs';
import { usePdfReader } from '../src/ui/pdf-reader.js';
import manifest from '../manifest.json' with { type: 'json' };

afterEach(cleanup);

const SIGNATURE = { png: 'data:image/png;base64,AAAA', ratio: 2 };

function setup({ signature = SIGNATURE, onSign = async () => true } = {}) {
  const api = fakeApi({ handlers: { 'ui.openDialog': async () => signature } });
  const texts = manifest.locales.en;
  api.i18n = { ...api.i18n, t: (key) => String(texts[key] ?? key), getLocale: () => 'en' };
  const signed = [];
  function Reader() {
    const bytesRef = useRef(new Uint8Array([37, 80, 68, 70]));
    const pdf = usePdfReader({ api, active: true, bytesRef, name: 'a.pdf', drawUrl: 'https://draw.example.org', onSign: async (s, spot) => { signed.push([s, spot]); return onSign(s, spot); } });
    return h('div', null, pdf.controls, pdf.bar, pdf.body);
  }
  render(h(Reader));
  const frame = screen.getByTestId('drive-pdf');
  const posted = [];
  frame.contentWindow.postMessage = (m) => posted.push(m);
  const fromFrame = (data) => act(() => { window.dispatchEvent(new MessageEvent('message', { data: { konbipdf: 1, ...data }, source: frame.contentWindow })); });
  fromFrame({ type: 'state', page: 1, pages: 2, percent: 100, fit: 'page-width' });
  return { api, posted, signed, fromFrame };
}

describe('Sign in the PDF reader', () => {
  it('places the signature, asks where it is, and signs a copy there', async () => {
    const { posted, signed, fromFrame } = setup();
    fireEvent.click(screen.getByRole('button', { name: 'PDF' }));
    fireEvent.click(screen.getByRole('menuitem', { name: 'Sign' }));
    await waitFor(() => expect(posted.some((m) => m.type === 'place')).toBe(true));
    expect(posted.find((m) => m.type === 'place')).toMatchObject({ image: SIGNATURE.png, ratio: 2 });
    expect(screen.getByTestId('pdf-sign-bar')).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Sign' })).toBeNull();      // no second one while placing

    fireEvent.click(screen.getByTestId('pdf-sign-save'));
    await waitFor(() => expect(posted.some((m) => m.type === 'where')).toBe(true));
    const { id } = posted.find((m) => m.type === 'where');
    fromFrame({ type: 'spot', id, ok: true, page: 2, x: 300, y: 80, width: 160, height: 80, rotate: 0 });
    await waitFor(() => expect(signed).toHaveLength(1));
    expect(signed[0]).toEqual([SIGNATURE, { page: 2, x: 300, y: 80, width: 160, height: 80, rotate: 0 }]);
    await waitFor(() => expect(posted.some((m) => m.type === 'unplace')).toBe(true));
    expect(screen.queryByTestId('pdf-sign-bar')).toBeNull();
  });

  it('keeps the signature placed when saving fails', async () => {
    const { posted, fromFrame } = setup({ onSign: async () => false });
    fireEvent.click(screen.getByRole('button', { name: 'PDF' }));
    fireEvent.click(screen.getByRole('menuitem', { name: 'Sign' }));
    await waitFor(() => expect(posted.some((m) => m.type === 'place')).toBe(true));
    fireEvent.click(screen.getByTestId('pdf-sign-save'));
    await waitFor(() => expect(posted.some((m) => m.type === 'where')).toBe(true));
    fromFrame({ type: 'spot', id: posted.find((m) => m.type === 'where').id, ok: true, page: 1, x: 1, y: 1, width: 2, height: 1, rotate: 0 });
    await waitFor(() => expect(screen.getByTestId('pdf-sign-save').disabled).toBe(false));
    expect(posted.some((m) => m.type === 'unplace')).toBe(false);
    expect(screen.getByTestId('pdf-sign-bar')).toBeTruthy();
  });

  it('does nothing when the signature dialog is cancelled, and Cancel takes a placed one away', async () => {
    const cancelled = setup({ signature: null });
    fireEvent.click(screen.getByRole('button', { name: 'PDF' }));
    fireEvent.click(screen.getByRole('menuitem', { name: 'Sign' }));
    await new Promise((r) => setTimeout(r, 20));
    expect(cancelled.posted.some((m) => m.type === 'place')).toBe(false);
    cleanup();

    const { posted } = setup();
    fireEvent.click(screen.getByRole('button', { name: 'PDF' }));
    fireEvent.click(screen.getByRole('menuitem', { name: 'Sign' }));
    await waitFor(() => expect(screen.getByTestId('pdf-sign-bar')).toBeTruthy());
    fireEvent.click(screen.getByRole('button', { name: 'Cancel' }));
    expect(posted.some((m) => m.type === 'unplace')).toBe(true);
    expect(screen.queryByTestId('pdf-sign-bar')).toBeNull();
  });
});

describe('My signature', async () => {
  const { SignDialog } = await import('../src/ui/sign-dialog.js');
  const PNG = 'data:image/png;base64,iVBORw0KGgo=';
  const dialog = async (kept) => {
    const api = fakeApi();
    const texts = manifest.locales.en;
    api.i18n = { ...api.i18n, t: (key) => String(texts[key] ?? key), getLocale: () => 'en' };
    if (kept) await api.storage.set('signature', kept);
    const results = [];
    render(h(SignDialog, { api, onResult: (r) => results.push(r) }));
    return { api, results };
  };

  it('offers the kept signature first and gives it back', async () => {
    const { results } = await dialog({ png: PNG, ratio: 3 });
    await waitFor(() => expect(screen.getByTestId('drive-sign-kept')).toBeTruthy());
    fireEvent.click(screen.getByRole('button', { name: 'Place it' }));
    expect(results).toEqual([{ png: PNG, ratio: 3 }]);
  });

  it('starts on the pad when none is kept (or the kept one is broken), and Place it waits for ink', async () => {
    const { results } = await dialog({ png: 'javascript:1', ratio: 3 });
    await waitFor(() => expect(screen.getByTestId('drive-sign-pad')).toBeTruthy());
    expect(screen.queryByTestId('drive-sign-kept')).toBeNull();
    expect(screen.getByRole('button', { name: 'Place it' }).disabled).toBe(true);
    fireEvent.click(screen.getByRole('button', { name: 'Cancel' }));
    expect(results).toEqual([null]);
  });
});
