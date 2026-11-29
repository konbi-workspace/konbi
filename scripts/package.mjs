// Builds and packs the plugin into the zip you upload under Admin → Plugins in Bulwark.
//   npm run package    bulwark-vault.zip
//   npm run preview    bulwark-vault-preview.zip: the screens on invented data
import JSZip from 'jszip';
import { readFileSync, writeFileSync } from 'node:fs';
import { bundle } from './build.mjs';
import { MAX_ZIP_BYTES, refused } from './checks.mjs';

const preview = process.argv.includes('--preview');
await bundle({ preview });
const ZIP_DATE = new Date('2026-01-01T00:00:00Z'); // reproducible zips
const toLf = (s) => s.replace(/\r\n/g, '\n');
const manifest = JSON.parse(readFileSync('manifest.json', 'utf8'));
if (preview) {
  manifest.name = 'Vault (preview)';
  manifest.description = 'Vault screens on invented data, to judge the design. Nothing is saved.';
  delete manifest.credentials;
  manifest.permissions = ['ui:app-page'];
}
const code = toLf(readFileSync('dist/index.js', 'utf8'));
if (refused(code).length) throw new Error(`Bulwark would refuse this plugin: it contains ${refused(code).join(', ')}`);
const zip = new JSZip();
zip.file('manifest.json', `${JSON.stringify(manifest, null, 2)}\n`, { date: ZIP_DATE });
zip.file('index.js', code, { date: ZIP_DATE });
const bytes = await zip.generateAsync({ type: 'nodebuffer', compression: 'DEFLATE', compressionOptions: { level: 9 } });
if (bytes.length > MAX_ZIP_BYTES) throw new Error(`the zip is ${bytes.length} bytes; Bulwark takes at most ${MAX_ZIP_BYTES}`);
const name = preview ? 'bulwark-vault-preview.zip' : 'bulwark-vault.zip';
writeFileSync(name, bytes);
console.log(`wrote ${name} (${bytes.length} bytes)`);
