// See run.sh. Everything here is throwaway: the account, its password and the server.
import { execFileSync } from 'node:child_process';
import { client, ApiError } from '../../src/api/client.js';
import { newAccount, unlockWith, kdfFrom } from '../../src/crypto/account.js';
import { decryptFolder, decryptItem, encryptFolder, encryptItem, newDeviceId, TYPES } from '../../src/model/items.js';

const SERVER = 'https://vw';
const EMAIL = 'proof@konbi.test';
const PASSWORD = process.env.VAULT_PASSWORD;
const results = [];
const check = (name, passed, detail = '') => { results.push(passed); console.log(`${passed ? 'PASS' : 'FAIL'} ${name}${detail ? `: ${detail}` : ''}`); };

for (let i = 0; ; i += 1) {
  try { if ((await fetch(`${SERVER}/alive`, { signal: AbortSignal.timeout(2000) })).ok) break; } catch { /* not yet */ }
  if (i > 60) throw new Error('Vaultwarden did not start');
  await new Promise((r) => setTimeout(r, 1000));
}

const send = (method, path, { headers, body }) => fetch(SERVER + path, { method, headers, body });
const api = client(send, { authHeader: 'authorization' });

// ── account, created with sign-up closed (as vault-service will) ──
async function plain(path, body, headers = {}) {
  return fetch(SERVER + path, { method: 'POST', redirect: 'manual', headers: { 'content-type': 'application/json', accept: 'application/json', ...headers }, body });
}
const login = await fetch(`${SERVER}/admin`, { method: 'POST', redirect: 'manual', headers: { 'content-type': 'application/x-www-form-urlencoded' }, body: new URLSearchParams({ token: process.env.ADMIN_TOKEN }) });
const cookie = (login.headers.getSetCookie()[0] ?? '').split(';')[0];
check('admin sign-in', cookie.startsWith('VW_ADMIN='), String(login.status));

const verification = (email) => plain('/identity/accounts/register/send-verification-email', JSON.stringify({ email, name: 'Proof' }));
check('sign-up is closed to an address nobody invited', !(await verification('stranger@konbi.test')).ok);
const invited = await plain('/admin/invite', JSON.stringify({ email: EMAIL }), { cookie });
check('invitation', invited.ok, String(invited.status));
const token = await (await verification(EMAIL)).json();
const made = await newAccount(PASSWORD, EMAIL);
const registered = await plain('/identity/accounts/register/finish', JSON.stringify({ ...made.registration, emailVerificationToken: token }));
check('registration', registered.ok, `${registered.status} ${registered.ok ? '' : (await registered.text()).slice(0, 200)}`);

// ── unlock with the plugin's code ──
const kdf = kdfFrom(await api.prelogin(EMAIL));
const unlock = await unlockWith(PASSWORD, EMAIL, kdf);
const session = await api.signIn(EMAIL, unlock.hash, newDeviceId());
const keys = { ...(await unlock.open({ key: session.Key, privateKey: session.PrivateKey })) };
check('the plugin signs in and opens its keys', !!keys.userKey && !!keys.privateKey);
const userId = (await api.sync()).profile.id;

// ── the plugin writes ──
const folder = await api.createFolder(await encryptFolder('Maison é', keys.userKey));
const OURS = [
  { type: TYPES.login, name: 'Plugin login', notes: 'line 1\nline 2 é', folderId: folder.id, favorite: true,
    fields: [{ type: 0, name: 'Plain', value: 'v1', linkedId: null }, { type: 1, name: 'Hidden', value: 'v2', linkedId: null }],
    login: { username: 'ours', password: 'pw-ours-1', totp: 'JBSWY3DPEHPK3PXP', uris: [{ uri: 'https://example.org/a', match: null }] } },
  { type: TYPES.note, name: 'Plugin note', notes: 'secret note' },
  { type: TYPES.card, name: 'Plugin card', card: { cardholderName: 'A B', brand: 'Visa', number: '4111111111111111', expMonth: '4', expYear: '2030', code: '123' } },
  { type: TYPES.identity, name: 'Plugin identity', identity: { firstName: 'Ada', lastName: 'L', email: 'ada@example.org', ssn: '1234' } },
];
for (const item of OURS) await api.createItem(await encryptItem(item, keys, userId));
check('the plugin saves a folder and four items', true);

// ── Bitwarden's client reads them ──
const env = { ...process.env, BW_PASSWORD: PASSWORD, BITWARDENCLI_APPDATA_DIR: '/tmp/bw-data' };
const bw = (...args) => execFileSync('bw', [...args, '--nointeraction'], { env, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] }).trim();
const encode = (value) => Buffer.from(JSON.stringify(value)).toString('base64');
try {
  console.log(`bw ${bw('--version')}`);
  bw('config', 'server', SERVER);
  env.BW_SESSION = bw('login', EMAIL, '--passwordenv', 'BW_PASSWORD', '--raw');
  check('Bitwarden\'s client signs in to the account the plugin made', !!env.BW_SESSION);
  bw('sync');
  const theirs = JSON.parse(bw('list', 'items'));
  const folders = JSON.parse(bw('list', 'folders'));
  check('their client reads the folder', folders.some((f) => f.name === 'Maison é'));
  const byName = Object.fromEntries(theirs.map((i) => [i.name, i]));
  const l = byName['Plugin login'];
  check('their client reads the login', l?.login.username === 'ours' && l.login.password === 'pw-ours-1' && l.login.totp === 'JBSWY3DPEHPK3PXP'
    && l.login.uris[0].uri === 'https://example.org/a' && l.notes === 'line 1\nline 2 é' && l.favorite === true && l.folderId === folder.id
    && l.fields.map((f) => f.value).join() === 'v1,v2');
  check('their client reads the note, card and identity', byName['Plugin note']?.notes === 'secret note' && byName['Plugin card']?.card.number === '4111111111111111'
    && byName['Plugin card'].card.code === '123' && byName['Plugin identity']?.identity.ssn === '1234');

  // ── their client writes and changes; the plugin reads ──
  bw('create', 'folder', encode({ name: 'Their folder' }));
  bw('create', 'item', encode({ type: 1, name: 'Their login', notes: 'from bw', favorite: false, fields: [{ type: 1, name: 'h', value: 'x' }],
    login: { username: 'them', password: 'pw-theirs', totp: null, uris: [{ uri: 'https://bw.example', match: null }] } }));
  l.login.password = 'pw-changed-by-bw';
  bw('edit', 'item', l.id, encode(l));
  const read = async () => {
    const all = await api.sync();
    return { raw: all.ciphers, items: await Promise.all(all.ciphers.map((c) => decryptItem(c, keys))), folders: await Promise.all(all.folders.map((f) => decryptFolder(f, keys.userKey))) };
  };
  let got = await read();
  check('the plugin reads everything their client wrote', got.items.every((i) => !i.unreadable) && got.folders.some((f) => f.name === 'Their folder'),
    got.items.filter((i) => i.unreadable).map((i) => i.unreadable).join());
  const t = got.items.find((i) => i.name === 'Their login');
  check('their new item', t?.login.username === 'them' && t.login.password === 'pw-theirs' && t.login.uris[0].uri === 'https://bw.example' && t.notes === 'from bw' && t.fields[0].value === 'x');
  const changed = got.items.find((i) => i.name === 'Plugin login');
  check('their change to our item', changed?.login.password === 'pw-changed-by-bw' && changed.raw.passwordHistory?.length >= 1);
  console.log(`items with a key of their own: ${got.raw.filter((c) => c.key).length} of ${got.raw.length}`);

  // Vaultwarden calls a copy out of date only when its own is two seconds newer or more.
  await new Promise((r) => setTimeout(r, 2500));

  // ── the plugin changes theirs, and their client reads it ──
  await api.updateItem(t.id, await encryptItem({ ...t, name: 'Their login, changed', login: { ...t.login, password: 'pw-by-plugin' } }, keys, userId));
  await api.updateItem(changed.id, await encryptItem({ ...changed, login: { ...changed.login, password: 'pw-ours-3' } }, keys, userId));
  bw('sync');
  const after = JSON.parse(bw('list', 'items'));
  const t2 = after.find((i) => i.id === t.id);
  check('their client reads the plugin\'s change to their item', t2?.name === 'Their login, changed' && t2.login.password === 'pw-by-plugin' && t2.login.uris[0].uri === 'https://bw.example');
  check('password history is kept for both', t2?.passwordHistory?.[0]?.password === 'pw-theirs'
    && after.find((i) => i.id === changed.id)?.passwordHistory?.map((h) => h.password).join() === 'pw-changed-by-bw,pw-ours-1');

  // an out-of-date copy must not overwrite
  const stale = await encryptItem({ ...changed, name: 'stale' }, keys, userId);
  const refused = await api.updateItem(changed.id, stale).then(() => null, (e) => e);
  check('a save from an out-of-date copy is refused', refused instanceof ApiError && /out of date/i.test(refused.message), refused?.message?.slice(0, 80));

  // trash, restore, delete
  await api.trashItem(t.id);
  bw('sync');
  check('trash', JSON.parse(bw('list', 'items', '--trash')).some((i) => i.id === t.id));
  await api.restoreItem(t.id);
  bw('sync');
  check('restore', JSON.parse(bw('list', 'items')).some((i) => i.id === t.id));
  await api.deleteItem(t.id);
  bw('sync');
  check('delete', !JSON.parse(bw('list', 'items')).some((i) => i.id === t.id));
} catch (error) {
  // Their output may repeat what was typed: only the error text, without the secrets.
  const said = String(error.stderr || error.message).split(PASSWORD).join('***').slice(0, 600);
  check('Bitwarden\'s client', false, said);
}

const wrong = await unlockWith(`${PASSWORD}x`, EMAIL, kdf);
check('a wrong password is refused', await api.signIn(EMAIL, wrong.hash, newDeviceId()).then(() => false, (e) => e.status === 400));
const passed = results.filter(Boolean).length;
console.log(`interoperability: ${passed} of ${results.length} passed`);
process.exit(passed === results.length ? 0 : 1);
