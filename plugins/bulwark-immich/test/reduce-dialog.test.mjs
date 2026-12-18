// @vitest-environment jsdom
import { describe, expect, it } from 'vitest';
import { act, createElement as h } from 'react';
import { createRoot } from 'react-dom/client';
import { ReduceDialog } from '../src/ui/dialogs.js';
import { DEFAULTS } from '../src/lib/reduce.js';

globalThis.IS_REACT_ACT_ENVIRONMENT = true;

describe('the lighter copies dialog', () => {
  it('gives the size and quality, Drive’s by default', async () => {
    let got;
    const el = document.body.appendChild(document.createElement('div'));
    const root = createRoot(el);
    await act(async () => root.render(h(ReduceDialog, { api: { i18n: { t: (k) => k } }, count: 3, defaults: DEFAULTS, onDone: (v) => { got = v; } })));
    await act(async () => el.querySelector('[data-testid="reduce-go"]').click());
    expect(got).toEqual({ quality: '75', max: '2560' });
    await act(async () => root.unmount());
  });
});
