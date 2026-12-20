// The format of SPEC 7 against an independent implementation (node:crypto).
import { createCipheriv, createHash, createHmac, createPublicKey, constants, pbkdf2Sync, publicEncrypt, randomBytes } from 'node:crypto';
import { describe, expect, it } from 'vitest';
import { newAccount, organisationKeys, unlockWith, kdfFrom } from '../src/crypto/account.js';
import { checkKdf, DEFAULT_KDF, masterKey, signInHash, stretch } from '../src/crypto/kdf.js';
import { decryptText, encryptText, parse, symmetricKey } from '../src/crypto/symmetric.js';

const PASSWORD = 'correct horse battery staple é';
const EMAIL = ' Alice@Example.ORG ';

function sealed(bytes, raw) {
  const iv = randomBytes(16);
  const cipher = createCipheriv('aes-256-cbc', raw.subarray(0, 32), iv);
  const data = Buffer.concat([cipher.update(bytes), cipher.final()]);
  const mac = createHmac('sha256', raw.subarray(32)).update(iv).update(data).digest();
  return `2.${iv.toString('base64')}|${data.toString('base64')}|${mac.toString('base64')}`;
}
const referenceMaster = () => pbkdf2Sync(PASSWORD.normalize('NFC'), 'alice@example.org', 600000, 32, 'sha256');
const referenceStretch = (master) => Buffer.concat(['enc', 'mac'].map((info) => createHmac('sha256', master).update(info).update(Buffer.from([1])).digest()));

describe('derivation', () => {
  it('derives the master key and sign-in hash as the reference does', async () => {
    const master = await masterKey(PASSWORD, EMAIL, DEFAULT_KDF);
    expect(Buffer.from(master)).toEqual(referenceMaster());
    expect(await signInHash(master, PASSWORD)).toBe(pbkdf2Sync(referenceMaster(), PASSWORD, 1, 32, 'sha256').toString('base64'));
  });

  it('stretches the master key as the reference does', async () => {
    const value = sealed(Buffer.from('secret'), referenceStretch(referenceMaster()));
    expect(await decryptText(value, await stretch(new Uint8Array(referenceMaster())))).toBe('secret');
  });

  it('refuses weak or unknown settings', () => {
    expect(() => checkKdf({ type: 0, iterations: 599999 })).toThrow(expect.objectContaining({ code: 'weak-kdf' }));
    expect(() => checkKdf({ type: 0, iterations: 5000 })).toThrow(expect.objectContaining({ code: 'weak-kdf' }));
    expect(() => checkKdf({ type: 1, iterations: 3, memory: 15, parallelism: 4 })).toThrow(expect.objectContaining({ code: 'weak-kdf' }));
    expect(() => checkKdf({ type: 1, iterations: 3, memory: 64 })).toThrow(expect.objectContaining({ code: 'weak-kdf' }));
    expect(() => checkKdf({ type: 2, iterations: 900000 })).toThrow(expect.objectContaining({ code: 'unsupported' }));
    expect(() => checkKdf({ type: 1, iterations: 3, memory: 64, parallelism: 4 })).not.toThrow();
  });

  it('says when Argon2id is needed and none is given', async () => {
    await expect(masterKey(PASSWORD, EMAIL, { type: 1, iterations: 3, memory: 64, parallelism: 4 })).rejects.toMatchObject({ code: 'argon2' });
  });

  it('gives Argon2id the hashed address as salt', async () => {
    let seen;
    await masterKey('p', EMAIL, { type: 1, iterations: 3, memory: 64, parallelism: 4 }, async (o) => { seen = o; return new Uint8Array(32); });
    expect(Buffer.from(seen.salt)).toEqual(createHash('sha256').update('alice@example.org').digest());
    expect(seen).toMatchObject({ iterations: 3, memoryKiB: 65536, parallelism: 4 });
  });

  it('reads the settings in both spellings', () => {
    expect(kdfFrom({ kdf: 0, kdfIterations: 600000, kdfMemory: null })).toEqual({ type: 0, iterations: 600000 });
    expect(kdfFrom({ Kdf: 1, KdfIterations: 3, KdfMemory: 64, KdfParallelism: 4 })).toEqual({ type: 1, iterations: 3, memory: 64, parallelism: 4 });
  });
});

describe('encrypted strings', () => {
  const raw = randomBytes(64);
  const key = () => symmetricKey(new Uint8Array(raw));

  it('reads the reference and is read back', async () => {
    const mine = await encryptText('héllo', await key());
    const [iv, data, mac] = parse(mine) && [parse(mine).iv, parse(mine).data, parse(mine).mac];
    expect(Buffer.from(createHmac('sha256', raw.subarray(32)).update(iv).update(data).digest())).toEqual(Buffer.from(mac));
    expect(await decryptText(mine, await key())).toBe('héllo');
    expect(await decryptText(sealed(Buffer.from('x'.repeat(1000)), raw), await key())).toBe('x'.repeat(1000));
  });

  it('uses a new IV every time', async () => {
    const k = await key();
    expect(await encryptText('a', k)).not.toBe(await encryptText('a', k));
  });

  it('refuses a changed value before decrypting', async () => {
    const value = sealed(Buffer.from('secret'), raw);
    for (const at of [0, 1, 2]) {
      const parts = value.slice(2).split('|');
      const bytes = Buffer.from(parts[at], 'base64');
      bytes[0] ^= 1;
      parts[at] = bytes.toString('base64');
      await expect(decryptText(`2.${parts.join('|')}`, await key())).rejects.toMatchObject({ code: 'integrity' });
    }
    await expect(decryptText(value, await symmetricKey(new Uint8Array(randomBytes(64))))).rejects.toMatchObject({ code: 'integrity' });
  });

  it('refuses other types and broken values', async () => {
    const k = await key();
    for (const [value, code] of [['0.aaaa|bbbb', 'unsupported'], ['7.abcd', 'unsupported'], ['2.aaaa', 'format'], ['plain', 'format'], [null, 'format'], ['2.AAAA|AAAA|AAAA', 'format']]) {
      await expect(decryptText(value, k)).rejects.toMatchObject({ code });
    }
  });
});

describe('account', () => {
  it('is opened again with the password, and receives a shared key', { timeout: 30000 }, async () => {
    const made = await newAccount(PASSWORD, EMAIL);
    const body = made.registration;
    expect(body.email).toBe('alice@example.org');
    expect(JSON.stringify(body)).not.toContain(PASSWORD);
    expect(body.masterPasswordAuthentication.kdf).toEqual(body.masterPasswordUnlock.kdf);

    const unlock = await unlockWith(PASSWORD, EMAIL, DEFAULT_KDF);
    expect(unlock.hash).toBe(body.masterPasswordAuthentication.masterPasswordAuthenticationHash);
    const keys = await unlock.open({ key: body.masterPasswordUnlock.masterKeyWrappedUserKey, privateKey: body.userAsymmetricKeys.encryptedPrivateKey });
    expect(await decryptText(await encryptText('mine', made.userKey), keys.userKey)).toBe('mine');

    const orgRaw = randomBytes(64);
    const publicKey = createPublicKey({ key: Buffer.from(body.userAsymmetricKeys.publicKey, 'base64'), format: 'der', type: 'spki' });
    const wrapped = publicEncrypt({ key: publicKey, padding: constants.RSA_PKCS1_OAEP_PADDING, oaepHash: 'sha1' }, orgRaw);
    const orgs = await organisationKeys(keys.privateKey, [{ id: 'o1', key: `4.${wrapped.toString('base64')}` }]);
    expect(await decryptText(sealed(Buffer.from('ours'), orgRaw), orgs.o1)).toBe('ours');
  });

  it('is not opened by another password', { timeout: 30000 }, async () => {
    const { registration } = await newAccount(PASSWORD, EMAIL);
    const unlock = await unlockWith(`${PASSWORD}!`, EMAIL, DEFAULT_KDF);
    await expect(unlock.open({ key: registration.masterPasswordUnlock.masterKeyWrappedUserKey })).rejects.toMatchObject({ code: 'integrity' });
  });
});
