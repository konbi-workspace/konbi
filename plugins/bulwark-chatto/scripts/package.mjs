// Packs manifest.json and dist/index.js into bulwark-chatto.zip, the file
// you upload under Admin → Plugins in Bulwark. Run `npm run package`.
import JSZip from 'jszip';
import { readFileSync, writeFileSync } from 'node:fs';
import { MAX_ZIP_BYTES, refused } from './checks.mjs';

const ZIP_DATE = new Date('2026-01-01T00:00:00Z'); // reproducible zips
const toLf = (s) => s.replace(/\r\n/g, '\n');
const zip = new JSZip();
zip.file('manifest.json', toLf(readFileSync('manifest.json', 'utf8')), { date: ZIP_DATE });
const code = toLf(readFileSync('dist/index.js', 'utf8'));
if (refused(code).length) throw new Error(`Bulwark would refuse this plugin: it contains ${refused(code).join(', ')}`);
zip.file('index.js', code, { date: ZIP_DATE });
const bytes = await zip.generateAsync({ type: 'nodebuffer', compression: 'DEFLATE', compressionOptions: { level: 9 } });
if (bytes.length > MAX_ZIP_BYTES) throw new Error(`the zip is ${bytes.length} bytes; Bulwark takes at most ${MAX_ZIP_BYTES}`);
writeFileSync('bulwark-chatto.zip', bytes);
console.log(`wrote bulwark-chatto.zip (${bytes.length} bytes)`);
