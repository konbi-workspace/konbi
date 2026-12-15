import { describe, expect, it } from 'vitest';
import { parseCsv } from '../src/model/csv.js';
import { fromBitwarden, fromCsv, importFolders, readImport } from '../src/model/import.js';
import { protect, toBitwarden, unprotect } from '../src/model/export.js';
import { health } from '../src/model/health.js';
import { encryptFile, decryptFile } from '../src/crypto/file.js';
import { symmetricKey } from '../src/crypto/symmetric.js';
import { random } from '../src/crypto/bytes.js';
import { TYPES } from '../src/model/items.js';

describe('csv', () => {
  it('reads quotes, doubled quotes, breaks inside values and both line endings', () => {
    expect(parseCsv('﻿a,b,c\r\n"1,x","say ""hi""","two\nlines"\n\n,,\nlast,,z')).toEqual([
      ['a', 'b', 'c'], ['1,x', 'say "hi"', 'two\nlines'], ['last', '', 'z']]);
  });
});

describe('import', () => {
  it('reads Chrome, Firefox, KeePass, KeePassXC and Bitwarden CSV', () => {
    const chrome = fromCsv('name,url,username,password,note\nShop,https://shop.example/x,ada,"p,1",hello\n');
    expect(chrome.format).toBe('chrome');
    expect(chrome.items[0]).toMatchObject({ type: TYPES.login, name: 'Shop', notes: 'hello', login: { username: 'ada', password: 'p,1', uris: [{ uri: 'https://shop.example/x' }] } });
    const firefox = fromCsv('"url","username","password","httpRealm","formActionOrigin","guid"\n"https://a.example:8443","u","p",,"https://a.example","{g}"\n"chrome://FirefoxAccounts","x","y",,"",""\n');
    expect(firefox).toMatchObject({ format: 'firefox', items: [{ name: 'a.example:8443' }] });
    expect(firefox.skipped).toHaveLength(1);
    const keepass = fromCsv('"Account","Login Name","Password","Web Site","Comments"\n"Bank","u","p","https://bank.example","c"\n');
    expect(keepass).toMatchObject({ format: 'keepass', items: [{ name: 'Bank', notes: 'c', login: { username: 'u' } }] });
    const xc = fromCsv('"Group","Title","Username","Password","URL","Notes","TOTP"\n"Root/Work/Web","A","u","p","","","ABC"\n"Root","B","","","","",""\n');
    expect(xc.items.map((i) => i.folder)).toEqual(['Work/Web', null]);
    expect(xc.items[0].login).toMatchObject({ totp: 'ABC', uris: [] });
    const bw = fromCsv('folder,favorite,type,name,notes,fields,reprompt,login_uri,login_username,login_password,login_totp\nHome,1,login,L,n,"pin: 1\nplain",0,"https://a.example,https://b.example",u,p,\n,,note,N,text,,,,,,\n');
    expect(bw.items[0]).toMatchObject({ favorite: true, folder: 'Home', fields: [{ name: 'pin', value: '1' }, { name: 'plain', value: '' }] });
    expect(bw.items[0].login.uris).toHaveLength(2);
    expect(bw.items[1]).toMatchObject({ type: TYPES.note, notes: 'text' });
    expect(importFolders(bw.items)).toEqual(['Home']);
    expect(() => fromCsv('a,b\n1,2\n')).toThrow(/unknown columns/);
  });

  it('reads Bitwarden JSON, leaving out the Trash and unknown kinds', () => {
    const read = readImport(JSON.stringify({ folders: [{ id: 'f', name: 'F' }], items: [
      { type: 1, name: 'a', folderId: 'f', login: { username: 'u', uris: null } },
      { type: 5, name: 'ssh' }, { type: 2, name: 'gone', deletedDate: '2026-01-01' }] }));
    expect(read.items).toHaveLength(1);
    expect(read.items[0]).toMatchObject({ folder: 'F', login: { username: 'u', password: '', uris: [] } });
    expect(read.skipped.map((s) => s.reason)).toEqual(['type', 'trashed']);
    expect(readImport('{"encrypted":true,"passwordProtected":true,"data":"x"}').protected).toBeTruthy();
    expect(() => readImport('{"encrypted":true,"data":"x"}')).toThrow(/another account/);
    expect(() => readImport('{nope')).toThrow(/not JSON/);
    expect(() => readImport('{"x":1}')).toThrow(/not an export/);
  });
});

const ITEM = { id: '1', type: 1, name: 'A', notes: '', favorite: true, folderId: 'f', deletedDate: null, organizationId: null, unreadable: null,
  fields: [{ type: 1, name: 'pin', value: '1', linkedId: null }], history: [{ password: 'old', lastUsedDate: '2026-01-01T00:00:00Z' }],
  login: { username: 'u', password: 'p', totp: '', uris: [{ uri: 'https://a.example', match: null }] } };

describe('export', () => {
  it('writes personal items outside the Trash, opens only with its password, and reads back', async () => {
    const { data, left } = toBitwarden({ folders: [{ id: 'f', name: 'F' }], items: [ITEM, { ...ITEM, id: '2', deletedDate: 'x' }, { ...ITEM, id: '3', organizationId: 'o' }, { ...ITEM, id: '4', unreadable: 'integrity' }] });
    expect(data.items).toHaveLength(1);
    expect(left).toBe(1);
    const file = JSON.parse(await protect(data, 'a file password, long'));
    expect(file).toMatchObject({ encrypted: true, passwordProtected: true, kdfType: 0, kdfIterations: 600000 });
    expect(JSON.stringify(file)).not.toContain('a.example');
    const back = fromBitwarden(await unprotect(file, 'a file password, long'));
    expect(back.items[0]).toMatchObject({ name: 'A', favorite: true, folder: 'F', login: { username: 'u', password: 'p' }, history: [{ password: 'old' }], fields: [{ name: 'pin', value: '1' }] });
    await expect(unprotect(file, 'another password, long')).rejects.toMatchObject({ code: 'integrity' });
  });
});

describe('health', () => {
  it('finds weak and repeated passwords outside the Trash', () => {
    const login = (id, password, extra = {}) => ({ ...ITEM, id, name: id, login: { ...ITEM.login, password }, ...extra });
    const result = health([login('a', 'short1'), login('b', 'Vn4$tR8-qLm2_Zc7'), login('c', 'Vn4$tR8-qLm2_Zc7'), login('d', 'short1', { deletedDate: 'x' }), login('e', '')]);
    expect(result.checked).toBe(3);
    expect(result.weak.map((i) => i.id)).toEqual(['a']);
    expect(result.reused.map((g) => g.map((i) => i.id))).toEqual([['b', 'c']]);
  });
});

describe('files', () => {
  it('come back, and not when changed', async () => {
    const key = await symmetricKey(random(64));
    const bytes = random(1000);
    const sealed = await encryptFile(bytes, key);
    expect(sealed[0]).toBe(2);
    expect(await decryptFile(sealed, key)).toEqual(bytes);
    sealed[60] ^= 1;
    await expect(decryptFile(sealed, key)).rejects.toMatchObject({ code: 'integrity' });
    await expect(decryptFile(sealed.subarray(0, 20), key)).rejects.toMatchObject({ code: 'format' });
  });
});
