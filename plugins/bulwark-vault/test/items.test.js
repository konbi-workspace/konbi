import { randomBytes } from 'node:crypto';
import { describe, expect, it } from 'vitest';
import { decryptText, encryptBytes, encryptText, symmetricKey } from '../src/crypto/symmetric.js';
import { decryptFolder, decryptItem, encryptFolder, encryptItem, newDeviceId, TYPES } from '../src/model/items.js';

const newKey = () => symmetricKey(new Uint8Array(randomBytes(64)));
const setup = async () => ({ userKey: await newKey(), organisations: { o1: await newKey() } });
const LOGIN = {
  type: TYPES.login, name: 'Bank', notes: 'two\nlines', favorite: true, folderId: 'f1',
  fields: [{ type: 1, name: 'PIN', value: '0000', linkedId: null }],
  login: { username: 'alice', password: 'first', totp: '', uris: [{ uri: 'https://bank.example', match: null }] },
};
// What the server answers after a save: the body plus its own fields.
const stored = (body, extra = {}) => ({ ...body, id: 'i1', revisionDate: '2026-01-01T00:00:00.000000Z', edit: true, ...extra });

describe('items', () => {
  it('go to the server encrypted and come back', async () => {
    const keys = await setup();
    const body = await encryptItem(LOGIN, keys, 'u1');
    expect(body.encryptedFor).toBe('u1');
    for (const secret of ['Bank', 'alice', 'first', 'bank.example', 'PIN', '0000', 'lines']) expect(JSON.stringify(body)).not.toContain(secret);
    const item = await decryptItem(stored(body), keys);
    expect(item).toMatchObject({ ...LOGIN, unreadable: null, editable: true });
  });

  it('of a shared vault use its key', async () => {
    const keys = await setup();
    const body = await encryptItem({ ...LOGIN, organizationId: 'o1' }, keys, 'u1');
    expect(await decryptText(body.name, keys.organisations.o1)).toBe('Bank');
    expect((await decryptItem(stored(body), keys)).name).toBe('Bank');
  });

  it('keep what other clients put there when changed', async () => {
    const keys = await setup();
    const own = randomBytes(64);
    const wrapped = await encryptBytes(new Uint8Array(own), keys.userKey);
    const itemKey = await symmetricKey(new Uint8Array(own));
    const raw = stored({
      type: 1, name: await encryptText('Bank', itemKey), key: wrapped, reprompt: 1,
      login: { username: await encryptText('alice', itemKey), password: await encryptText('first', itemKey), fido2Credentials: [{ kept: true }],
        uri: await encryptText('https://old.example', itemKey), uris: [] },
    });
    const item = await decryptItem(raw, keys);
    expect(item.login.username).toBe('alice');
    const now = new Date('2026-02-03T04:05:06Z');
    const body = await encryptItem({ ...item, login: { ...item.login, password: 'second' } }, keys, 'u1', now);
    expect(body.key).toBe(wrapped);
    expect(body.reprompt).toBe(1);
    expect(body.lastKnownRevisionDate).toBe(raw.revisionDate);
    expect(body.login.fido2Credentials).toEqual([{ kept: true }]);
    expect(body.login.uri).toBeUndefined();
    expect(await decryptText(body.login.password, itemKey)).toBe('second');
    expect(body.passwordHistory).toEqual([{ password: raw.login.password, lastUsedDate: now.toISOString() }]);
    expect(body.login.passwordRevisionDate).toBe(now.toISOString());
  });

  it('keep no history when the password stays', async () => {
    const keys = await setup();
    const item = await decryptItem(stored(await encryptItem(LOGIN, keys, 'u1')), keys);
    const body = await encryptItem({ ...item, name: 'Bank 2' }, keys, 'u1');
    expect(body.passwordHistory).toBeNull();
  });

  it('that cannot be read are listed and never overwritten', async () => {
    const keys = await setup();
    const body = await encryptItem(LOGIN, keys, 'u1');
    const item = await decryptItem(stored(body), { userKey: await newKey() });
    expect(item).toMatchObject({ unreadable: 'integrity', editable: false, name: '' });
    await expect(encryptItem(item, keys, 'u1')).rejects.toMatchObject({ code: 'unsupported' });
    expect((await decryptItem(stored({ ...body, name: '7.abc' }), keys)).unreadable).toBe('unsupported');
  });

  it('of a type this plugin does not edit are read-only', async () => {
    const keys = await setup();
    const item = await decryptItem(stored({ type: 5, name: await encryptText('ssh', keys.userKey) }), keys);
    expect(item).toMatchObject({ name: 'ssh', editable: false });
    await expect(encryptItem(item, keys, 'u1')).rejects.toMatchObject({ code: 'unsupported' });
  });

  it('cover cards, identities and notes', async () => {
    const keys = await setup();
    for (const item of [
      { type: TYPES.card, name: 'Visa', card: { number: '4111', code: '123' } },
      { type: TYPES.identity, name: 'Me', identity: { firstName: 'A', ssn: '1' } },
      { type: TYPES.note, name: 'Note', notes: 'n' },
    ]) {
      const read = await decryptItem(stored(await encryptItem(item, keys, 'u1')), keys);
      expect(read).toMatchObject(item);
    }
  });

  it('go in folders with encrypted names', async () => {
    const keys = await setup();
    const body = await encryptFolder('Home', keys.userKey);
    expect(body.name).not.toContain('Home');
    expect(await decryptFolder({ id: 'f1', ...body }, keys.userKey)).toEqual({ id: 'f1', name: 'Home', unreadable: null });
  });

  it('device identifiers look like UUIDs', () => {
    expect(newDeviceId()).toMatch(/^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/);
  });
});
