import { describe, expect, it } from 'vitest';
import { showPage } from '../src/lib/page.js';

describe('the Vault in the app bar', () => {
  it('has an open padlock while the vault is unlocked', async () => {
    const icons = [];
    const api = { i18n: { t: (k) => k }, ui: { setPages: async ([page]) => icons.push(page.icon) } };
    await showPage(api);
    await showPage(api, true);
    expect(icons).toEqual(['lock', 'lock-open']);
  });
});
