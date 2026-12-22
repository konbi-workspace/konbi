// Folders that feed a website (SPEC F43).
import { describe, expect, it } from 'vitest';
import { SITE_COLOR, forgetSitePaths } from '../src/lib/sites.js';
import { SYNC_COLOR } from '../src/lib/sync.js';
import manifest from '../manifest.json' with { type: 'json' };

describe('the website folder\'s icon', () => {
  it('has a colour of its own, and a label', () => {
    expect(SITE_COLOR).not.toBe(SYNC_COLOR);
    expect(manifest.locales.en['site.folder']).toBeTruthy();
    expect(() => forgetSitePaths()).not.toThrow();
  });
});
