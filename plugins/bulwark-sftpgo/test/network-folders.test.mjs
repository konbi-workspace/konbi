// @vitest-environment jsdom
import { createElement as h } from 'react';
import { cleanup, render, screen, waitFor } from '@testing-library/react';
import { afterEach, describe, expect, it } from 'vitest';
import { forgetNetworkFolders, useNetworkFolders } from '../src/lib/mounts.js';

const View = ({ api }) => h('p', { 'data-testid': 'paths' }, [...useNetworkFolders(api)].join(','));
const api = (kept) => ({ storage: { get: async () => kept, set: async () => {} }, proxy: { accounts: async () => [] } });

describe('network folders', () => {
  afterEach(() => { cleanup(); forgetNetworkFolders(); });
  it('keep the last list read when the service does not answer', async () => {
    render(h(View, { api: api(['/zion']) }));
    await waitFor(() => expect(screen.getByTestId('paths').textContent).toBe('/zion'));
  });
});
