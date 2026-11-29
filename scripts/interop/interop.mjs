// See run.sh. Everything here is throwaway: the account, its password and the server.
import { execFileSync, spawnSync } from 'node:child_process';
import { mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { realVault } from '../../src/lib/session.js';
import { fromBitwarden, fromCsv, readImport } from '../../src/model/import.js';
import { unprotect } from '../../src/model/export.js';
import { code, parseTotp } from '../../src/model/totp.js';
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

/** What the plugin is given in Bulwark, with the proxy and vault-service stood in for. */
const hostFor = (email, creator) => {
  const stored = new Map();
  const who = { email, address: email };       // the account's address, and the directory's
  return {
    who,
    storage: { get: async (k) => stored.get(k), set: async (k, v) => { stored.set(k, v); } },
    proxy: {
      accounts: async () => [{ credentialId: 'service', connected: true, origin: SERVER }],
      async fetch(_credential, url, init) {
        if (url === `${SERVER}/me`) return { status: 200, body: JSON.stringify({ state: 'ready', ...who, creator }) };
        const headers = { ...init.headers };
        if (headers['x-vault-token']) { headers.authorization = headers['x-vault-token']; delete headers['x-vault-token']; }
        const res = await fetch(url, { method: init.method ?? 'GET', headers, body: init.body });
        const body = init.responseType === 'arraybuffer' ? new Uint8Array(await res.arrayBuffer()) : await res.text();
        return { status: res.status, body };
      },
    },
  };
};
const host = hostFor(EMAIL, true);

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

  // ── the app's own session: attachments, import, export, deleting the vault ──
  const vault = realVault(host);
  await vault.status();
  let mine = await vault.unlock(PASSWORD);
  const of = (name) => mine.items.find((i) => i.name === name);
  const same = (a, b) => Buffer.from(a).equals(Buffer.from(b));

  const content = Buffer.from('a plan, with an é\n'.repeat(4000));
  mine = await vault.attach(of('Plugin login'), { name: 'plan é.txt', bytes: new Uint8Array(content) });
  const file = of('Plugin login').attachments[0];
  check('a file is attached and named', file?.name === 'plan é.txt' && file.size > content.length);
  check('the app opens its own file again', same(await vault.download(of('Plugin login'), file), content));
  mkdirSync('/tmp/out/', { recursive: true });
  bw('sync');
  bw('get', 'attachment', 'plan é.txt', '--itemid', changed.id, '--output', '/tmp/out/');
  check('their client opens the file', same(readFileSync('/tmp/out/plan é.txt'), content));
  const theirFile = Buffer.from(Array.from({ length: 70000 }, (_, i) => (i * 7) % 256));
  writeFileSync('/tmp/theirs.bin', theirFile);
  await new Promise((r) => setTimeout(r, 2500));
  bw('create', 'attachment', '--file', '/tmp/theirs.bin', '--itemid', changed.id);
  mine = (await vault.refresh()) ?? mine;
  const other = of('Plugin login').attachments.find((a) => a.name === 'theirs.bin');
  check('the app opens their file', !!other && same(await vault.download(of('Plugin login'), other), theirFile));
  mine = await vault.removeAttachment(of('Plugin login'), other.id);
  check('a file is removed', of('Plugin login').attachments.map((a) => a.name).join() === 'plan é.txt');

  const keepass = fromCsv('"Group","Title","Username","Password","URL","Notes","TOTP"\n"Root/Web","Imported one","u1","p,""1""","https://one.example","two\nlines","JBSWY3DPEHPK3PXP"\n"Root","Imported two","u2","p2","","",""\n');
  const bitwarden = fromBitwarden({ folders: [{ id: 'a', name: 'Maison é' }], items: [{ type: 1, name: 'Imported three', folderId: 'a', favorite: true,
    login: { username: 'u3', password: 'p3-new', uris: [{ uri: 'https://three.example', match: 3 }] }, fields: [{ type: 1, name: 'pin', value: '9' }],
    passwordHistory: [{ password: 'p3-old', lastUsedDate: '2025-01-01T00:00:00Z' }] }, { type: 3, name: 'Imported card', card: { number: '5555', brand: 'Mastercard' } },
    { type: 2, name: 'Too long', notes: 'x'.repeat(20000), secureNote: { type: 0 } }] });
  const before = mine.items.length;
  mine = await vault.importItems([...keepass.items, ...bitwarden.items]);
  check('an import adds what it can and names what it can\'t', mine.added === 4 && mine.tooLong.join() === 'Too long' && mine.items.length === before + 4, `${mine.added} ${mine.tooLong}`);
  check('into folders, reusing one of the same name', mine.folders.filter((f) => f.name === 'Maison é').length === 1 && mine.folders.some((f) => f.name === 'Web')
    && of('Imported three').folderId === folder.id && !of('Imported two').folderId);
  bw('sync');
  const seen = Object.fromEntries(JSON.parse(bw('list', 'items')).map((i) => [i.name, i]));
  check('their client reads what was imported', seen['Imported one']?.login.password === 'p,"1"' && seen['Imported one'].notes === 'two\nlines' && seen['Imported one'].login.totp === 'JBSWY3DPEHPK3PXP'
    && seen['Imported three']?.favorite === true && seen['Imported three'].login.uris[0].match === 3 && seen['Imported three'].passwordHistory?.[0]?.password === 'p3-old'
    && seen['Imported card']?.card.number === '5555',
    JSON.stringify(['one', 'three'].map((n) => { const s = seen[`Imported ${n}`] ?? {}; return [s.login?.password, s.notes, s.login?.totp, s.favorite, s.login?.uris, s.passwordHistory?.map((h) => h.password)]; })));

  const FILE_PASSWORD = `file ${PASSWORD}`;
  check('export asks for the master password', await vault.exportAll(`${PASSWORD}x`, FILE_PASSWORD).then(() => false, (e) => e.code === 'integrity'));
  const exported = await vault.exportAll(PASSWORD, FILE_PASSWORD);
  const back = fromBitwarden(await unprotect(JSON.parse(exported.text), FILE_PASSWORD));
  check('the export reads back', back.items.length === exported.count && exported.count === mine.items.filter((i) => !i.deletedDate).length && !exported.text.includes('Imported one'));
  check('and not with another password', await unprotect(JSON.parse(exported.text), `${FILE_PASSWORD}x`).then(() => false, (e) => e.code === 'integrity'));
  writeFileSync('/tmp/ours.json', exported.text);
  const typed = spawnSync('bw', ['import', 'bitwardenjson', '/tmp/ours.json'], { env, encoding: 'utf8', input: `${FILE_PASSWORD}\n`, timeout: 60000 });
  bw('sync');
  const twice = JSON.parse(bw('list', 'items')).filter((i) => i.name === 'Imported one').length;
  check('their client imports the export', twice === 2, twice === 2 ? '' : String(typed.stderr || typed.stdout).split(FILE_PASSWORD).join('***').split(PASSWORD).join('***').slice(-300));
  bw('export', '--format', 'encrypted_json', '--password', FILE_PASSWORD, '--output', '/tmp/theirs.json');
  const theirExport = readImport(readFileSync('/tmp/theirs.json', 'utf8'));
  const opened = fromBitwarden(await unprotect(theirExport.protected, FILE_PASSWORD));
  check('the app reads their protected export', opened.items.length >= exported.count && opened.items.some((i) => i.name === 'Imported three' && i.login.password === 'p3-new'));

  // ── shared vaults: two people, their client as the reference ──
  const SECOND = 'second@konbi.test';
  const SECOND_PASSWORD = `second ${PASSWORD}`;
  await plain('/admin/invite', JSON.stringify({ email: SECOND }), { cookie });
  const secondToken = await (await verification(SECOND)).json();
  const secondMade = await newAccount(SECOND_PASSWORD, SECOND);
  await plain('/identity/accounts/register/finish', JSON.stringify({ ...secondMade.registration, emailVerificationToken: secondToken }));
  const second = realVault(hostFor(SECOND, false));
  await second.status();
  let his = await second.unlock(SECOND_PASSWORD);
  const latest = async (who, now) => (await who.refresh()) ?? now;
  const refusedBy = (job) => job().then(() => false, () => true);

  check('only the named address creates a shared vault', await refusedBy(() => second.shared.create('Mine', 'x')));
  mine = await vault.shared.create('konbi', 'Équipe');
  const org = mine.organisations[0];
  const team = mine.collections[0];
  check('a shared vault is made, with one owner and one collection', org?.name === 'konbi' && org.owners === 1 && team?.name === 'Équipe' && !team.readOnly);
  bw('sync');
  check('their client reads it', JSON.parse(bw('list', 'organizations')).some((o) => o.id === org.id) && JSON.parse(bw('list', 'collections')).some((c) => c.id === team.id && c.name === 'Équipe'));

  check('the phrase of one\'s own key is theirs', (await vault.shared.myFingerprint()) === bw('get', 'fingerprint', 'me'));
  const phrase = await second.shared.myFingerprint();
  const proofOfSecond = await vault.shared.fingerprintOf(his.userId);
  check('both sides and their client say the same phrase for someone', proofOfSecond.phrase === phrase && bw('get', 'fingerprint', his.userId) === phrase);
  check('the only owner\'s vault can\'t be deleted', await vault.destroy(PASSWORD).then(() => false, (e) => /last owner/i.test(e.message)));

  mine = await vault.shared.invite(org.id, SECOND, { roles: { [team.id]: 'edit' } });
  let people = await vault.shared.members(org.id);
  const member = people.find((p) => p.email === SECOND);
  check('someone added waits to be confirmed', member?.status === 1 && member.userId === his.userId);
  his = await latest(second, his);
  check('and is told so, without the key', his.waiting.map((o) => o.name).join() === 'konbi' && his.organisations.length === 0);
  check('confirming needs the compared key', await refusedBy(() => vault.shared.confirm(org.id, member)));
  mine = await vault.shared.confirm(org.id, member, proofOfSecond.publicKey);
  his = await latest(second, his);
  check('once confirmed they have the vault and the collection', his.organisations[0]?.name === 'konbi' && !his.organisations[0].manages && his.collections.map((c) => c.name).join() === 'Équipe' && !his.waiting.length);

  // The export came back as a second copy: take the one with the file.
  const original = () => mine.items.find((i) => i.id === changed.id);
  const moving = original();
  const secretWas = moving.login.password;
  mine = await vault.shared.move(moving, org.id, [team.id]);
  const moved = original();
  check('an item moves in, with its history and file', moved.organizationId === org.id && !moved.unreadable && moved.login.password === secretWas
    && moved.history.length >= 1 && moved.attachments[0]?.name === 'plan é.txt' && same(await vault.download(moved, moved.attachments[0]), content));
  his = await latest(second, his);
  const hisCopy = () => his.items.find((i) => i.id === moved.id);
  check('the other person reads it all', hisCopy()?.login.password === secretWas && hisCopy().history.length >= 1 && hisCopy().editable
    && same(await second.download(hisCopy(), hisCopy().attachments[0]), content));
  check('and nothing of the personal vault', his.items.length === 1);
  bw('sync');
  const theirView = JSON.parse(bw('get', 'item', moved.id));
  rmSync('/tmp/out/plan é.txt');
  bw('get', 'attachment', 'plan é.txt', '--itemid', moved.id, '--output', '/tmp/out/');
  check('their client reads the moved item and its file', theirView.organizationId === org.id && theirView.login.password === secretWas
    && theirView.passwordHistory?.length >= 1 && same(readFileSync('/tmp/out/plan é.txt'), content));

  // an item with a key of its own
  bw('create', 'item', encode({ type: 1, name: 'Their own-key item', login: { username: 'k', password: 'pw-own-key' } }));
  mine = await latest(vault, mine);
  mine = await vault.shared.move(of('Their own-key item'), org.id, [team.id]);
  his = await latest(second, his);
  check('an item made by their client moves too', his.items.find((i) => i.name === 'Their own-key item')?.login.password === 'pw-own-key');

  const made2 = await second.save({ type: TYPES.login, name: 'Made by the second', notes: '', favorite: false, folderId: null, fields: [], organizationId: org.id, collectionIds: [team.id], login: { username: 's', password: 'pw-second', totp: '', uris: [] } });
  his = made2;
  mine = await latest(vault, mine);
  bw('sync');
  check('a member creates directly in a collection', of('Made by the second')?.login.password === 'pw-second' && JSON.parse(bw('get', 'item', made2.id)).login.password === 'pw-second');
  await new Promise((r) => setTimeout(r, 2500));
  his = await second.save({ ...hisCopy(), login: { ...hisCopy().login, password: 'pw-edited-by-second' } });
  mine = await latest(vault, mine);
  check('a member\'s change reaches the others', original().login.password === 'pw-edited-by-second' && original().history[0].password === secretWas);

  mine = await vault.shared.saveCollection(org.id, 'Direction');
  const direction = mine.collections.find((c) => c.name === 'Direction');
  mine = await vault.shared.saveCollection(org.id, 'Bureau', team.id);
  his = await latest(second, his);
  check('a renamed collection keeps who sees it', his.collections.map((c) => c.name).join() === 'Bureau' && !!hisCopy());
  await new Promise((r) => setTimeout(r, 2500));
  mine = await vault.shared.setCollections(original(), [direction.id]);
  his = await latest(second, his);
  check('an item moved to a collection they don\'t have is gone for them', !hisCopy() && original()?.collectionIds.join() === direction.id);

  people = await vault.shared.members(org.id);
  mine = await vault.shared.setAccess(org.id, people.find((p) => p.email === SECOND), { roles: { [team.id]: 'read', [direction.id]: 'read' } });
  his = await latest(second, his);
  check('read access reads', hisCopy()?.login.password === 'pw-edited-by-second' && !hisCopy().editable);
  check('and doesn\'t write', await refusedBy(() => second.save({ ...hisCopy(), editable: true, name: 'no' }))
    && await refusedBy(() => second.save({ type: TYPES.note, name: 'no', notes: 'no', fields: [], organizationId: org.id, collectionIds: [team.id] })));
  check('a member can\'t manage', await refusedBy(() => second.shared.members(org.id)) && await refusedBy(() => second.shared.saveCollection(org.id, 'no')));

  mine = await vault.shared.removeCollection(org.id, direction.id);
  mine = await vault.shared.removeMember(org.id, member.id);
  his = await latest(second, his);
  check('someone removed loses it all', !his.organisations.length && !his.collections.length && !his.items.length);

  mine = await vault.shared.invite(org.id, SECOND, { owner: true });
  people = await vault.shared.members(org.id);
  const again = await vault.shared.fingerprintOf(his.userId);
  mine = await vault.shared.confirm(org.id, people.find((p) => p.email === SECOND), again.publicKey);
  his = await latest(second, his);
  check('a second owner sees every item and manages', mine.organisations[0].owners === 2 && his.organisations[0].manages && his.items.filter((i) => i.organizationId).length === 3
    && his.items.every((i) => !i.unreadable) && (await second.shared.members(org.id)).length === 2);

  check('deleting a shared vault asks for the master password', await vault.shared.destroy(org.id, `${PASSWORD}x`).then(() => false, (e) => e.code === 'integrity'));
  mine = await vault.shared.destroy(org.id, PASSWORD);
  his = await latest(second, his);
  check('a deleted shared vault is gone for everyone', !mine.organisations.length && !mine.items.some((i) => i.organizationId) && !his.organisations.length && !his.items.length);

  // ── the account: master password, two-step sign-in, address ──
  const NEW = `new ${PASSWORD}`;
  const MOVED_TO = 'proof.moved@konbi.test';
  const held = (await vault.refresh()) ?? mine;
  check('the account says how it is set', await vault.account().then((a) => a.iterations === 600000 && !a.twoStep && a.email === EMAIL));
  check('a new master password asks for the current one', await vault.changePassword(`${PASSWORD}x`, NEW, 700000).then(() => false, (e) => e.code === 'integrity'));
  await vault.changePassword(PASSWORD, NEW, 700000);
  check('the old password is refused', await vault.unlock(PASSWORD).then(() => false, (e) => e.code === 'integrity'));
  mine = await vault.unlock(NEW);
  check('the new one opens the same items, with more rounds', mine.items.length === held.items.length && mine.items.every((i) => !i.unreadable)
    && (await api.prelogin(EMAIL)).kdfIterations === 700000, `${mine.items.length} ${held.items.length}`);
  env.BW_PASSWORD = NEW;
  bw('logout');
  env.BW_SESSION = bw('login', EMAIL, '--passwordenv', 'BW_PASSWORD', '--raw');
  check('their client signs in with the new password', JSON.parse(bw('list', 'items')).some((i) => i.name === 'Imported one'));

  const step = async () => {
    // Early in a 30-second window: the server takes the one before and the one after too.
    while (Math.floor(Date.now() / 1000) % 30 > 8) await new Promise((r) => setTimeout(r, 1000));
    return Math.floor(Date.now() / 30000);
  };
  const codeAt = async (key, at) => (await code(parseTotp(key), at * 30000)).code;
  let prepared = await vault.prepareTwoStep(NEW);
  let at = await step();
  check('a wrong code turns nothing on', await vault.enableTwoStep(prepared, '000000').then(() => false, (e) => e.code === 'second-wrong') && !(await vault.account()).twoStep);
  const recovery = await vault.enableTwoStep(prepared, await codeAt(prepared.key, at - 1));
  check('two-step sign-in is on, with a recovery code', !!recovery && (await vault.account()).twoStep);
  vault.lock();
  check('unlocking then asks for a code', await vault.unlock(NEW).then(() => false, (e) => e.code === 'second-step'));
  check('a wrong code is told from a wrong password', await vault.unlock(NEW, { code: '000000' }).then(() => false, (e) => e.code === 'second-wrong')
    && await vault.unlock(`${NEW}x`, { code: '000000' }).then(() => false, (e) => e.code === 'integrity'));
  mine = await vault.unlock(NEW, { code: await codeAt(prepared.key, at), remember: true });
  check('the code opens it', mine.items.length === held.items.length);
  vault.lock();
  check('a remembered browser isn\'t asked again', !!(await vault.unlock(NEW)));
  bw('logout');
  const typedCode = await codeAt(prepared.key, at + 1);
  env.BW_SESSION = bw('login', EMAIL, '--passwordenv', 'BW_PASSWORD', '--method', '0', '--code', typedCode, '--raw');
  check('their client signs in with a code', !!env.BW_SESSION);
  await vault.disableTwoStep(NEW);
  vault.lock();
  check('turned off, the password is enough', !!(await vault.unlock(NEW)) && !(await vault.account()).twoStep);

  prepared = await vault.prepareTwoStep(NEW);
  at = await step();
  const second_ = await vault.enableTwoStep(prepared, await codeAt(prepared.key, at - 1));
  check('the recovery code can be read again', (await vault.recoveryCode(NEW)) === second_);
  vault.lock();
  await host.storage.set('vault.remember', null);
  mine = await vault.unlock(NEW, { code: second_, recovery: true });
  check('the recovery code opens it and turns two-step off', mine.items.length === held.items.length && !(await vault.account()).twoStep);

  host.who.address = MOVED_TO;
  await vault.status();
  check('a new konbi address is noticed', (await vault.account()).address === MOVED_TO);
  await vault.changeAddress(NEW);
  host.who.email = MOVED_TO;
  await vault.status();
  mine = await vault.unlock(NEW);
  check('the vault moves to it and opens', mine.items.length === held.items.length && mine.items.every((i) => !i.unreadable));
  bw('logout');
  env.BW_SESSION = bw('login', MOVED_TO, '--passwordenv', 'BW_PASSWORD', '--raw');
  check('their client signs in under the new address', JSON.parse(bw('list', 'items')).some((i) => i.name === 'Imported one'));

  check('deleting the vault asks for the master password', await vault.destroy(`${NEW}x`).then(() => false, (e) => e.code === 'integrity'));
  await vault.destroy(NEW);
  const gone = await unlockWith(NEW, MOVED_TO, { type: 0, iterations: 700000 });
  check('the deleted vault can\'t be signed in to', await api.signIn(MOVED_TO, gone.hash, newDeviceId()).then(() => false, (e) => e.status === 400));
} catch (error) {
  // Their output may repeat what was typed: only the error text, without the secrets.
  const said = `${String(error.stderr || error.message).split(PASSWORD).join('***').slice(0, 600)} ${String(error.stack ?? '').split('\n').filter((l) => l.includes('/w/')).slice(0, 4).join(' | ')}`;
  check('Bitwarden\'s client', false, said);
}

const wrong = await unlockWith(`${PASSWORD}x`, EMAIL, kdf);
check('a wrong password is refused', await api.signIn(EMAIL, wrong.hash, newDeviceId()).then(() => false, (e) => e.status === 400));
const passed = results.filter(Boolean).length;
console.log(`interoperability: ${passed} of ${results.length} passed`);
process.exit(passed === results.length ? 0 : 1);
