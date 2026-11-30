import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { slots } from '../src/index.js';

const manifest = JSON.parse(readFileSync('manifest.json', 'utf8'));

describe('settings', () => {
  it('has none: no page in Settings, no preferences, no permission for either', () => {
    expect(Object.keys(slots)).not.toContain('settings-section');
    expect(manifest.settingsSchema).toBeUndefined();
    expect(manifest.permissions).not.toContain('ui:settings-section');
  });
});
