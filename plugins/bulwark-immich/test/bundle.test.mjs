import { describe, expect, it } from 'vitest';
import { build } from 'esbuild';
import { fileURLToPath } from 'node:url';

describe('the bundle', () => {
  // The webmail refuses to install a plugin that builds code from text.
  it('has nothing the webmail’s install refuses (lib/extension-package.ts)', async () => {
    const res = await build({ entryPoints: [fileURLToPath(new URL('../src/index.js', import.meta.url))], bundle: true, write: false, format: 'cjs', platform: 'browser',
      external: ['react', 'react-dom', 'react-dom/client', 'react/jsx-runtime', '@plugin-host', '@plugin-host/ui'], logLevel: 'silent' });
    expect(res.outputFiles[0].text).not.toMatch(/\beval\s*\(|\bnew\s+Function\s*\(|document\.cookie|document\.write|innerHTML\s*=/);
  });
});
