// Builds dist/index.js, the plugin's one file. With --preview, the screens run on invented
// data held in memory (src/lib/sample.js); the real build contains none of it.
import { build } from 'esbuild';
import { fileURLToPath } from 'node:url';

export async function bundle({ preview = false } = {}) {
  const vault = fileURLToPath(new URL(preview ? '../src/lib/vault-preview.js' : '../src/lib/vault.js', import.meta.url));
  const result = await build({
    entryPoints: ['src/index.js'], bundle: true, format: 'cjs', platform: 'browser', target: 'es2022', charset: 'utf8',
    outfile: 'dist/index.js', logLevel: 'info', metafile: true,
    plugins: [{ name: 'konbi-vault', setup(b) { b.onResolve({ filter: /^#vault$/ }, () => ({ path: vault })); } }],
    external: ['react', 'react-dom', 'react-dom/client', 'react/jsx-runtime', '@plugin-host', '@plugin-host/ui'],
  });
  const sample = Object.keys(result.metafile.inputs).some((f) => f.endsWith('lib/sample.js'));
  if (sample !== preview) throw new Error(preview ? 'the preview build has no sample data' : 'sample data got into the real build');
}

if (process.argv[1] === fileURLToPath(import.meta.url)) await bundle({ preview: process.argv.includes('--preview') });
