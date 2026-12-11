import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { slots } from '../src/index.js';

const manifest = JSON.parse(readFileSync('manifest.json', 'utf8'));

describe('settings', () => {
  it('has none: the page in Settings holds the credits only, and nothing is stored', () => {
    expect(Object.keys(slots)).toContain('settings-page');
    expect(Object.keys(slots)).not.toContain('settings-section');
    expect(manifest.settingsSchema).toBeUndefined();
  });
});
