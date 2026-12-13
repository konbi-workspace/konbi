// Builds and packs the plugin into the zip you upload under Admin → Plugins in Bulwark.
import { build } from 'esbuild';
import JSZip from 'jszip';
import { readFileSync, writeFileSync } from 'node:fs';
import { MAX_ZIP_BYTES, refused } from './checks.mjs';

await build({
  entryPoints: ['src/index.js'], bundle: true, format: 'cjs', platform: 'browser', target: 'es2022', charset: 'utf8',
  outfile: 'dist/index.js', logLevel: 'info', loader: { '.jpg': 'dataurl' },      // the paintings
  external: ['react', 'react-dom', 'react-dom/client', 'react/jsx-runtime', '@plugin-host', '@plugin-host/ui'],
});
const ZIP_DATE = new Date('2026-01-01T00:00:00Z'); // reproducible zips
const toLf = (s) => s.replace(/\r\n/g, '\n');
const code = toLf(readFileSync('dist/index.js', 'utf8'));
if (refused(code).length) throw new Error(`Bulwark would refuse this plugin: it contains ${refused(code).join(', ')}`);
const zip = new JSZip();
zip.file('manifest.json', toLf(readFileSync('manifest.json', 'utf8')), { date: ZIP_DATE });
zip.file('index.js', code, { date: ZIP_DATE });
const bytes = await zip.generateAsync({ type: 'nodebuffer', compression: 'DEFLATE', compressionOptions: { level: 9 } });
if (bytes.length > MAX_ZIP_BYTES) throw new Error(`the zip is ${bytes.length} bytes; Bulwark takes at most ${MAX_ZIP_BYTES}`);
writeFileSync('bulwark-weather.zip', bytes);
console.log(`wrote bulwark-weather.zip (${bytes.length} bytes)`);
