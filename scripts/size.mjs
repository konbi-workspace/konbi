// How big the finished plugin's libraries would make it, against Bulwark's 5 MB (SPEC 15.1,
// proof 6): today's plugin, then with every part of @chatto/client, every highlighted
// language and the video player. Run: npm install --no-save hls.js@1.7.3 && node scripts/size.mjs
import { build } from 'esbuild';
import { readdirSync, readFileSync } from 'node:fs';
import JSZip from 'jszip';
import { refused } from './checks.mjs';
import { plugins } from './build.mjs';

const LIBRARY = 'node_modules/@chatto/client/chatto-client/src';
const parts = readdirSync(LIBRARY, { recursive: true }).filter((f) => f.endsWith('.js') && !f.startsWith('svelte/') && f !== 'auth/csrf.js' /* replaced, see build.mjs */ && !/\.(test|spec)\./.test(f));
const everything = [
  "export * from './src/index.js';",
  ...parts.map((f, i) => `import * as m${i} from './${LIBRARY}/${f}';`),
  "import { all } from 'lowlight'; import Hls from 'hls.js';",
  `globalThis.keep = [all, Hls, ${parts.map((_, i) => `m${i}`).join(', ')}];`,
].join('\n');

for (const [name, entry] of [['today', "export * from './src/index.js';"], ['all libraries', everything]]) {
  for (const minify of [false, true]) {
    const { outputFiles } = await build({
      stdin: { contents: entry, resolveDir: '.', loader: 'js' }, bundle: true, format: 'cjs', platform: 'browser', target: 'es2022',
      charset: 'utf8', minify, write: false, logLevel: 'error', plugins,
      external: ['react', 'react-dom', 'react-dom/client', 'react/jsx-runtime', '@plugin-host', '@plugin-host/ui'],
    });
    const code = outputFiles[0].text;
    const zip = new JSZip();
    zip.file('manifest.json', readFileSync('manifest.json', 'utf8'));
    zip.file('index.js', code);
    const zipped = await zip.generateAsync({ type: 'nodebuffer', compression: 'DEFLATE', compressionOptions: { level: 9 } });
    const kb = (n) => `${Math.round(n / 1024)} KB`;
    console.log(`${name}, ${minify ? 'minified' : 'as built'}: ${kb(Buffer.byteLength(code))}, zip ${kb(zipped.length)}; refused by Bulwark: ${refused(code).join(', ') || 'nothing'}`);
  }
}
