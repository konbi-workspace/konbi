// Builds dist/index.js, the plugin's one file.
import { build } from 'esbuild';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

const REPLACED = { 'auth/csrf.js': fileURLToPath(new URL('../src/stubs/csrf.js', import.meta.url)) };
const used = new Set();

const replace = {
  name: 'konbi-replace',
  setup(b) {
    b.onResolve({ filter: /\.js$/ }, (args) => {
      if (!args.importer.includes('@chatto/client')) return undefined;
      const target = new URL(args.path, `file://${args.importer}`).pathname;
      const key = Object.keys(REPLACED).find((k) => target.endsWith(`/chatto-client/src/${k}`));
      if (!key) return undefined;
      used.add(key);
      return { path: REPLACED[key] };
    });
    b.onEnd(() => {
      // A new library version may move the file: then the build must say so.
      for (const k of Object.keys(REPLACED)) if (!used.has(k)) throw new Error(`nothing imported ${k}: check scripts/build.mjs`);
    });
  },
};

// The highlighter can also write into a page element, which this plugin never asks of it.
// Bulwark refuses an upload containing that assignment, so the line is taken out.
const noPageWrites = {
  name: 'konbi-no-page-writes',
  setup(b) {
    let found = false;
    b.onLoad({ filter: /highlight\.js[\\/]lib[\\/]core\.js$/ }, (args) => {
      const line = 'element.innerHTML = result.value;';
      const parts = readFileSync(args.path, 'utf8').split(line);
      if (parts.length !== 2) throw new Error('highlight.js changed: check scripts/build.mjs');
      found = true;
      return { contents: parts.join("throw new Error('highlightElement is not available');"), loader: 'js' };
    });
    b.onEnd(() => { if (!found) throw new Error('highlight.js core was not loaded: check scripts/build.mjs'); });
  },
};

export const plugins = [replace, noPageWrites];

await build({
  entryPoints: ['src/index.js'], bundle: true, format: 'cjs', platform: 'browser', target: 'es2022', charset: 'utf8',
  outfile: 'dist/index.js', logLevel: 'info', plugins,
  external: ['react', 'react-dom', 'react-dom/client', 'react/jsx-runtime', '@plugin-host', '@plugin-host/ui'],
});
