// Sync with my devices (SPEC F33): what Syncthing leaves is hidden, IDs are tidied, the service's
// reasons are told, and a folder is found in the listing.
import { describe, expect, it } from 'vitest';
import { REASONS, SYNC_COLOR, forgetSyncedPaths, isSyncMarker, reasonText, syncedFolder, tidyId } from '../src/lib/sync.js';
import { parseRoute } from '../src/lib/routes.js';
import manifest from '../manifest.json' with { type: 'json' };

const ID = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567ABCDEFGHIJKLMNOPQRSTUVWX';

describe('Syncthing\'s own files', () => {
  it('are hidden', () => {
    for (const name of ['.stfolder', '.stignore', '.stversions', '.syncthing.report.pdf.tmp', '~syncthing~report.pdf.tmp']) expect(isSyncMarker(name), name).toBe(true);
  });
  it('are only those', () => {
    for (const name of ['report.pdf', '.git', '.stfolder2', 'stfolder', 'my.syncthing.tmp.txt', 'a.sync-conflict-20260101-000000-ABC.txt']) expect(isSyncMarker(name), name).toBe(false);
  });
});

describe('a device ID', () => {
  it('is tidied into 8 groups of 7', () => {
    expect(tidyId(ID.toLowerCase())).toBe(ID.match(/.{7}/g).join('-'));
    expect(tidyId(ID.match(/.{7}/g).join(' - ')).length).toBe(63);
    expect(tidyId('')).toBe('');
  });
});

describe('the page and the folders', () => {
  it('has a route', () => { expect(parseRoute('~sync')).toEqual({ kind: 'sync' }); });
  it('finds a synced folder by its path, and not a neighbour', () => {
    const state = { folders: [{ id: 'konbi-1', path: '/a/b' }] };
    expect(syncedFolder(state, '/a/b').id).toBe('konbi-1');
    expect(syncedFolder(state, '/a')).toBe(null);
    expect(syncedFolder(null, '/a')).toBe(null);
  });
  it('tells every reason the service gives, in every language', () => {
    for (const lang of ['en', 'fr', 'de']) {
      const texts = manifest.locales[lang];
      const t = (key) => texts[key] ?? `MISSING ${key}`;
      for (const reason of Object.keys(REASONS)) expect(reasonText(t, reason), `${lang} ${reason}`).not.toMatch(/MISSING/);
      expect(reasonText(t, 'something new')).not.toMatch(/MISSING/);
    }
  });
  it('has a texts for finding a device', () => { for (const k of ['sync.look', 'sync.looking', 'sync.accept']) expect(manifest.locales.fr[k]).toBeTruthy(); });
  it('says it is beta, in every language', () => { for (const lang of ['en', 'fr', 'de']) for (const k of ['sync.beta', 'sync.betaNote']) expect(manifest.locales[lang][k], `${lang} ${k}`).toBeTruthy(); });
  it('has the texts of the four steps', () => { for (const lang of ['en', 'fr', 'de']) for (const k of ['sync.step1', 'sync.step2', 'sync.step3', 'sync.step4', 'sync.addressWarning', 'sync.nothingYet', 'sync.nothingYetLong']) expect(manifest.locales[lang][k], `${lang} ${k}`).toBeTruthy(); });
  it('has the texts for a folder offered by a device', () => { for (const lang of ['en', 'fr', 'de']) for (const k of ['sync.offers', 'sync.take', 'syncin.title', 'syncin.here']) expect(manifest.locales[lang][k], `${lang} ${k}`).toBeTruthy(); });
  it('has every text the page uses', () => {
    const fr = Object.keys(manifest.locales.fr).filter((k) => k.startsWith('sync.'));
    const en = Object.keys(manifest.locales.en).filter((k) => k.startsWith('sync.'));
    expect(fr.sort()).toEqual(en.sort());
    expect(Object.keys(manifest.locales.de).filter((k) => k.startsWith('sync.')).sort()).toEqual(en.sort());
  });
});

describe('the QR code of the server ID', () => {
  it('is a square of modules with the finder pattern at three corners', async () => {
    const { qrModules } = await import('../src/ui/qr-code.js');
    const rows = qrModules('FZEEDGJ-XXXXXXX-XXXXXXX-XXXXXXX-XXXXXXX-XXXXXXX-XXXXXXX-XXXXXXX');
    const n = rows.length;
    expect(n).toBeGreaterThanOrEqual(21);
    expect(rows.every((r) => r.length === n)).toBe(true);
    for (const [y, x] of [[0, 0], [0, n - 7], [n - 7, 0]]) {            // each finder pattern starts with 7 dark modules
      expect(rows[y].slice(x, x + 7).every(Boolean)).toBe(true);
    }
    expect(rows[n - 1][n - 1]).toBeDefined();
  });
});

describe('the synced folder\'s icon', () => {
  it('has a colour of its own, and a way to forget what was known', () => {
    expect(SYNC_COLOR).toContain('--color-success');
    expect(() => forgetSyncedPaths()).not.toThrow();
  });
});
