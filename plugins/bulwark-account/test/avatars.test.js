import { describe, it, expect } from 'vitest';
import { createAvatars } from '../src/lib/avatars.js';

const api = (answers) => {
  let calls = 0;
  return { calls: () => calls, proxy: {
    accounts: async () => [{ credentialId: 'service', connected: true, origin: 'http://admin-service:8005/' }],
    fetch: async () => { calls += 1; return answers(calls); },
  } };
};
const ok = { status: 200, body: JSON.stringify({ avatars: { 'alice@konbi.test': 'QUJD' } }) };

describe('avatars', () => {
  it('answers by address, whatever its case, with one reading', async () => {
    const a = api(() => ok); const of = createAvatars(a);
    expect(await of('Alice@konbi.test')).toBe('data:image/jpeg;base64,QUJD');
    expect(await of('bob@konbi.test')).toBeNull();
    expect(a.calls()).toBe(1);
  });
  it('reads again after a failure', async () => {
    const a = api((n) => (n === 1 ? { status: 502, body: '' } : ok)); const of = createAvatars(a);
    expect(await of('alice@konbi.test')).toBeNull();
    expect(await of('alice@konbi.test')).toBe('data:image/jpeg;base64,QUJD');
  });
});
