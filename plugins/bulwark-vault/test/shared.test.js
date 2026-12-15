// Shared vaults: who may do what, and the phrase two people compare.
import { describe, expect, it } from 'vitest';
import { accessList, confirmedOwners, openTo, ready, roleOf, writable } from '../src/model/shared.js';
import { fingerprint } from '../src/crypto/fingerprint.js';
import { decryptWith, encryptTo, generatePair, importPrivateKey, publicFrom } from '../src/crypto/rsa.js';
import { reseal } from '../src/model/items.js';
import { decryptText, encryptText, symmetricKey } from '../src/crypto/symmetric.js';
import { random, toBase64 } from '../src/crypto/bytes.js';

describe('roles', () => {
  it('reads and writes the server\'s access flags', () => {
    expect([roleOf(undefined), roleOf({ readOnly: true }), roleOf({ readOnly: false }), roleOf({ readOnly: true, manage: true })]).toEqual(['none', 'read', 'edit', 'edit']);
    expect(accessList({ a: 'read', b: 'none', c: 'edit' })).toEqual([
      { id: 'a', readOnly: true, hidePasswords: false, manage: false }, { id: 'c', readOnly: false, hidePasswords: false, manage: false }]);
  });

  it('lists what a member could open', () => {
    const items = [
      { id: 1, organizationId: 'o', collectionIds: ['a'] }, { id: 2, organizationId: 'o', collectionIds: ['b'] },
      { id: 3, organizationId: 'o', collectionIds: [] }, { id: 4, organizationId: null },
      { id: 5, organizationId: 'o', collectionIds: ['a'], deletedDate: 'x' }, { id: 6, organizationId: 'p', collectionIds: ['a'] },
    ];
    const ids = (member) => openTo(member, items, 'o').map((i) => i.id);
    expect(ids({ type: 2, collections: [{ id: 'a' }] })).toEqual([1]);
    expect(ids({ type: 0, collections: [] })).toEqual([1, 2, 3]);
    expect(ids({ type: 2 })).toEqual([]);
  });

  it('fills a vault only once it has two owners', () => {
    expect(confirmedOwners([{ type: 0, status: 2 }, { type: 0, status: 1 }, { type: 2, status: 2 }])).toBe(1);
    expect([ready({ owners: 1 }), ready({ owners: 2 }), ready({})]).toEqual([false, true, true]);
    const data = {
      organisations: [{ id: 'new', owners: 1 }, { id: 'o', owners: 2 }],
      collections: [{ id: 'a', organizationId: 'o' }, { id: 'b', organizationId: 'o', readOnly: true }, { id: 'c', organizationId: 'new' }],
    };
    expect(writable(data).map((c) => c.id)).toEqual(['a']);
  });
});

describe('the fingerprint phrase', () => {
  it('is five words, fixed by the account and its key', async () => {
    const key = toBase64(new Uint8Array(294).fill(7));
    const phrase = await fingerprint('11111111-1111-1111-1111-111111111111', key);
    expect(phrase.split(/-(?=[a-z])/).length).toBeGreaterThanOrEqual(5);
    expect(await fingerprint('11111111-1111-1111-1111-111111111111', key)).toBe(phrase);
    expect(await fingerprint('22222222-2222-2222-2222-222222222222', key)).not.toBe(phrase);
  });
});

describe('keys', () => {
  it('works out one\'s own public key from the private one', async () => {
    const pair = await generatePair();
    const own = await publicFrom(pair.privateKey.slice());
    expect(own).toBe(pair.publicKey);
    const secret = random(64);
    expect(await decryptWith(await importPrivateKey(pair.privateKey), await encryptTo(own, secret))).toEqual(secret);
  });

  it('moves every encrypted value of an item to another key, known or not', async () => {
    const from = await symmetricKey(random(64));
    const to = await symmetricKey(random(64));
    const seal = (text) => encryptText(text, from);
    const raw = {
      id: 'i', name: await seal('n'), notes: null, revisionDate: '2026-01-01T00:00:00Z',
      login: { password: await seal('p'), fido2Credentials: [{ keyValue: await seal('passkey'), counter: '0', creationDate: '2026-01-01T00:00:00Z' }] },
      passwordHistory: [{ password: await seal('old'), lastUsedDate: 'x' }],
    };
    const out = await reseal(raw, from, to);
    expect(await decryptText(out.name, to)).toBe('n');
    expect(await decryptText(out.login.password, to)).toBe('p');
    expect(await decryptText(out.login.fido2Credentials[0].keyValue, to)).toBe('passkey');
    expect(await decryptText(out.passwordHistory[0].password, to)).toBe('old');
    expect(out.login.fido2Credentials[0].creationDate).toBe('2026-01-01T00:00:00Z');
    expect([out.id, out.notes, out.revisionDate]).toEqual(['i', null, '2026-01-01T00:00:00Z']);
    await expect(decryptText(out.name, from)).rejects.toThrow();
  });
});
