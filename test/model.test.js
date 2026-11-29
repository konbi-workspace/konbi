import { describe, expect, it } from 'vitest';
import { counts, hostOf, matches, shown, subtitle, webAddress } from '../src/model/list.js';
import { DEFAULTS, generate, masterProblem, passphrase, SETS, strength, suggest } from '../src/model/password.js';
import { cleanSettings, DEFAULT_SETTINGS } from '../src/model/settings.js';
import { WORDS } from '../src/model/words.js';
import { base32, code, parseTotp } from '../src/model/totp.js';
import { TYPES } from '../src/model/items.js';

const login = (id, name, extra = {}) => ({ id, name, type: TYPES.login, favorite: false, folderId: null, deletedDate: null, fields: [], login: { username: 'ada', password: 'secret-value', uris: [{ uri: 'https://shop.example.com/x' }] }, ...extra });
const ITEMS = [
  login('1', 'Étude 10', { favorite: true, folderId: 'f' }), login('2', 'Étude 9'),
  { id: '3', name: 'Card', type: TYPES.card, favorite: false, folderId: 'f', deletedDate: null, fields: [], card: { brand: 'Visa', number: '4111 1111 1111 1234', code: '999' } },
  login('4', 'Gone', { deletedDate: '2026-01-01', favorite: true }),
];

describe('list', () => {
  it('shows each view, trashed items only in Trash', () => {
    expect(counts(ITEMS)).toEqual({ all: 3, favourites: 1, login: 2, card: 1, identity: 0, note: 0, trash: 1 });
    expect(shown(ITEMS, 'folder:f', '').map((i) => i.id)).toEqual(['3', '1']);
    expect(shown(ITEMS, 'login', '', 'en').map((i) => i.id)).toEqual(['2', '1']);   // 9 before 10
  });

  it('searches names, users and addresses without accents, and no secret', () => {
    expect(matches(ITEMS[0], 'etude SHOP ada')).toBe(true);
    expect(matches(ITEMS[0], 'secret')).toBe(false);
    expect(matches(ITEMS[2], '4111')).toBe(false);
    expect(matches({ ...ITEMS[0], fields: [{ type: 0, name: 'n', value: 'visible' }, { type: 1, name: 'h', value: 'hidden' }] }, 'visible')).toBe(true);
    expect(matches({ ...ITEMS[0], fields: [{ type: 1, name: 'h', value: 'hidden' }] }, 'hidden')).toBe(false);
  });

  it('describes a row without secrets', () => {
    expect(subtitle(ITEMS[2])).toBe('Visa •••• 1234');
    expect(subtitle(login('x', 'n', { login: { username: '', uris: [{ uri: 'example.org/a' }] } }))).toBe('example.org');
  });

  it('opens web addresses only', () => {
    expect(webAddress('example.org/a')).toBe('https://example.org/a');
    expect(webAddress('http://intranet')).toBe('http://intranet/');
    for (const bad of ['javascript:alert(1)', 'data:text/html,x', 'file:///etc/passwd', 'androidapp://com.example', '', null]) expect(webAddress(bad)).toBeNull();
    expect(hostOf('https://a.example:8443/x')).toBe('a.example:8443');
  });
});

describe('passwords', () => {
  it('have the length and every chosen set', () => {
    for (let i = 0; i < 200; i += 1) {
      const value = generate({ length: 12, upper: true, lower: true, digits: true, symbols: true });
      expect(value).toHaveLength(12);
      for (const set of Object.values(SETS)) expect([...value].some((c) => set.includes(c))).toBe(true);
    }
    expect(generate({ length: 30, digits: true })).toMatch(/^[2-9]{30}$/);
    expect(generate({ length: 2, lower: true })).toHaveLength(8);
    expect(generate({ length: 20 })).toMatch(/^[a-z]{20}$/);
  });

  it('refuse a poor master password', () => {
    expect(masterProblem('short', 'short', 'a@x.org')).toBe('short');
    expect(masterProblem('aaaaaaaaaaaaaa', 'aaaaaaaaaaaaaa', 'a@x.org')).toBe('repetitive');
    expect(masterProblem('camille.roux@x.org', 'camille.roux@x.org', 'Camille.Roux@x.org')).toBe('address');
    expect(masterProblem('river lamp ocean pin', 'river lamp ocean pan', 'a@x.org')).toBe('different');
    expect(masterProblem('river lamp ocean pin', 'river lamp ocean pin', 'a@x.org')).toBeNull();
  });

  it('indicate strength', () => {
    expect([strength(''), strength('abc'), strength('aaaaaaaaaaaaaaaaaaaa'), strength('river lamp ocean pin')]).toEqual([0, 1, 1, 4]);
  });
});

describe('one-time codes', () => {
  // RFC 6238, appendix B.
  const secret = new TextEncoder().encode('12345678901234567890');
  it('match the published values', async () => {
    for (const [seconds, expected] of [[59, '94287082'], [1111111109, '07081804'], [2000000000, '69279037'], [20000000000, '65353130']]) {
      expect((await code({ secret, digits: 8, period: 30, hash: 'SHA-1' }, seconds * 1000)).code).toBe(expected);
    }
    const long = new TextEncoder().encode('12345678901234567890123456789012');
    expect((await code({ secret: long, digits: 8, period: 30, hash: 'SHA-256' }, 59000)).code).toBe('46119246');
    expect((await code({ secret, digits: 6, period: 30, hash: 'SHA-1' }, 45000)).remaining).toBe(15);
  });

  it('read a key or an otpauth address', () => {
    expect(Buffer.from(base32('MZXW6YTBOI======')).toString()).toBe('foobar');
    expect(parseTotp('jbsw y3dp ehpk 3pxp')).toMatchObject({ digits: 6, period: 30, hash: 'SHA-1' });
    expect(parseTotp('otpauth://totp/a?secret=JBSWY3DPEHPK3PXP&digits=8&period=60&algorithm=SHA256')).toMatchObject({ digits: 8, period: 60, hash: 'SHA-256' });
    for (const bad of ['', 'not base32!', 'otpauth://hotp/a?secret=JBSWY3DP', 'otpauth://totp/a', 'otpauth://totp/a?secret=JBSWY3DP&digits=12', 'steam://ABC']) expect(parseTotp(bad)).toBeNull();
  });
});

describe('passphrases and settings', () => {
  it('makes words of the list, shaped as asked', () => {
    expect(WORDS).toHaveLength(7776);
    for (let i = 0; i < 100; i += 1) {
      const value = passphrase({ words: 4, separator: '.', capitalize: false, number: false });
      const parts = value.split('.');
      expect(parts).toHaveLength(4);
      for (const part of parts) expect(WORDS).toContain(part);
    }
    expect(passphrase({ words: 5, separator: ' ', capitalize: true, number: true }).replace(/\d/, '')).toMatch(/^([A-Z][a-z-]+ ){4}[A-Z][a-z-]+$/);
    expect(passphrase({ words: 99, separator: '/' }).split('-').length).toBeGreaterThanOrEqual(10);
    expect(suggest({ ...DEFAULTS, mode: 'words', number: false, separator: ' ' }).split(' ')).toHaveLength(5);
    expect(suggest(DEFAULTS)).toHaveLength(20);
  });

  it('turns anything stored into valid settings', () => {
    expect(cleanSettings(null)).toEqual(DEFAULT_SETTINGS);
    expect(cleanSettings({ lockMinutes: 600, generator: { mode: 'x', length: 3, words: '6', separator: '/' } })).toEqual(DEFAULT_SETTINGS);
    expect(cleanSettings({ lockMinutes: 5, generator: { mode: 'words', words: 7, upper: false } })).toMatchObject({ lockMinutes: 5, generator: { mode: 'words', words: 7, upper: false } });
  });
});
