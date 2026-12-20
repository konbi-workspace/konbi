import { describe, expect, it } from 'vitest';
import { blank, dayName, fromForm, toForm, withType } from '../src/lib/types.js';
import { ask } from '../src/lib/service.js';

describe('types', () => {
  it('round-trips the form, leaving out an empty second range', () => {
    const type = fromForm({ ...blank(), title: ' Point ', from2: '', to2: '', place: 'x' });
    expect(type).toMatchObject({ title: 'Point', place: '', hours: [['09:00', '12:00']] });
    expect(fromForm(toForm(type))).toEqual(type);
  });
  it('replaces a type in place and adds a new one at the end', () => {
    const list = [{ id: 'a' }, { id: 'b' }];
    expect(withType(list, { id: 'a', title: 'A' }).map((k) => k.id)).toEqual(['a', 'b']);
    expect(withType(list, { id: '' })).toHaveLength(3);
  });
  it('names days from Monday', () => expect(dayName(0, 'en')).toBe('Mon'));
});

describe('service', () => {
  const api = (status) => ({
    i18n: { locale: 'fr-FR' }, user: { getTimeZone: () => 'Europe/Paris' },
    proxy: {
      accounts: async () => [{ credentialId: 'service', connected: true, origin: 'http://s:1' }],
      fetch: async (id, url, opts) => ({ status, body: JSON.stringify({ url, sent: JSON.parse(opts.body) }) }),
    },
  });
  it('says who is where, and what is asked', async () => {
    expect(await ask(api(200), 'view')).toEqual({ url: 'http://s:1/api', sent: { op: 'view', zone: 'Europe/Paris', lang: 'fr' } });
  });
  it('throws with the status', async () => expect(ask(api(400), 'save')).rejects.toMatchObject({ status: 400 }));
});
