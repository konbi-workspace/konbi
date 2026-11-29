// The way to Chat's page in the webmail's Settings.
import { describe, expect, it, vi } from 'vitest';
import { openSettings, takeSettingsPath } from '../src/lib/settings-link.js';

const storage = () => {
  const kept = new Map();
  return { get: async (k) => kept.get(k) ?? null, set: async (k, v) => { kept.set(k, v); }, remove: async (k) => { kept.delete(k); } };
};
const webmail = (openPage) => ({ storage: storage(), ui: { openSettings: openPage }, toast: { info: vi.fn() } });

describe('the settings page', () => {
  it('is opened at the place asked for, once', async () => {
    const api = webmail(vi.fn(async () => true));
    expect(await openSettings(api, 'notifications/settings/room/R1', 1000)).toBe(true);
    expect(api.ui.openSettings).toHaveBeenCalledOnce();
    expect(await takeSettingsPath(api.storage, 2000)).toBe('notifications/settings/room/R1');
    expect(await takeSettingsPath(api.storage, 3000)).toBe('notifications/settings');
  });
  it('forgets a place that was asked for long ago', async () => {
    const api = webmail(vi.fn(async () => true));
    await openSettings(api, 'settings/time', 1000);
    expect(await takeSettingsPath(api.storage, 60_000)).toBe('notifications/settings');
  });
  it('opens on the first page without storage', async () => {
    expect(await takeSettingsPath(undefined)).toBe('notifications/settings');
  });
  it('says where the settings are when the webmail can’t go there', async () => {
    for (const open of [undefined, async () => false, async () => { throw new Error('no'); }]) {
      const api = webmail(open);
      expect(await openSettings(api)).toBe(false);
      expect(api.toast.info).toHaveBeenCalledOnce();
    }
  });
});
