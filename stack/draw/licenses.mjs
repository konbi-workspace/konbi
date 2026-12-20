// Copies the licence files of every package the pages are built from into dist/licenses/npm
// and lists them in dist/licenses/index.txt. Run after the build, with dev dependencies left out.
import { execFileSync } from 'node:child_process';
import { appendFileSync, copyFileSync, mkdirSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

let out;
try { out = execFileSync('npm', ['ls', '--omit=dev', '--all', '--parseable'], { encoding: 'utf8', maxBuffer: 1 << 26 }); }
catch (e) { out = e.stdout; }   // npm ls exits 1 over unmet optional peers; the list is complete
const dirs = out.split('\n').filter((d) => d.includes('node_modules'));
if (!dirs.length) throw new Error('no packages found');

mkdirSync('dist/licenses/npm', { recursive: true });
const lines = new Set();
for (const dir of dirs) {
  const p = JSON.parse(readFileSync(join(dir, 'package.json'), 'utf8'));
  const id = `${p.name.replace('/', '+')}@${p.version}`;
  const files = readdirSync(dir).filter((f) => /^(licen[sc]e|copying|notice|third[-_]party)/i.test(f) && !/\.(js|ts)$/i.test(f));
  if (files.length) mkdirSync(join('dist/licenses/npm', id), { recursive: true });
  for (const f of files) { try { copyFileSync(join(dir, f), join('dist/licenses/npm', id, f)); } catch { /* a folder */ } }
  const licence = typeof p.license === 'string' ? p.license : p.license?.type || 'see package';
  const repo = typeof p.repository === 'string' ? p.repository : p.repository?.url || '';
  lines.add(`${p.name} ${p.version} | ${licence} | ${files.length ? `npm/${id}/` : 'no licence file in the package'} | ${repo}`);
}
writeFileSync('dist/licenses/index.txt', 'Packages konbi draw is built from: name, version | licence | files | source\n\n');
appendFileSync('dist/licenses/index.txt', [...lines].sort().join('\n') + '\n');
console.log(`${lines.size} packages listed`);
