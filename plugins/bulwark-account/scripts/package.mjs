// Packs manifest.json, LICENSE and dist/index.js into bulwark-account.zip, the file
// you upload under Admin → Plugins in Bulwark. Run `npm run package`.
import JSZip from 'jszip';
import { readFileSync, writeFileSync } from 'node:fs';

const ZIP_DATE = new Date('2026-01-01T00:00:00Z'); // reproducible zips
const toLf = (s) => s.replace(/\r\n/g, '\n');
const zip = new JSZip();
zip.file('manifest.json', toLf(readFileSync('manifest.json', 'utf8')), { date: ZIP_DATE });
zip.file('LICENSE', toLf(readFileSync('LICENSE', 'utf8')), { date: ZIP_DATE });
zip.file('index.js', toLf(readFileSync('dist/index.js', 'utf8')), { date: ZIP_DATE });
writeFileSync('bulwark-account.zip', await zip.generateAsync({ type: 'nodebuffer', compression: 'DEFLATE', compressionOptions: { level: 9 } }));
console.log('wrote bulwark-account.zip');
