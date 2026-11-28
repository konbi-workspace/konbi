// Builds dist/index.js, the plugin's one file.
import { build } from 'esbuild';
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

await build({
  entryPoints: ['src/index.js'], bundle: true, format: 'cjs', platform: 'browser', target: 'es2022', charset: 'utf8',
  outfile: 'dist/index.js', logLevel: 'info', plugins: [replace],
  external: ['react', 'react-dom', 'react-dom/client', 'react/jsx-runtime', '@plugin-host', '@plugin-host/ui'],
});
