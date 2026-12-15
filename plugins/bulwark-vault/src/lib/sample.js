// An invented vault held in memory, for judging the screens (SPEC M0, proof 6). It is only
// part of the preview build: nothing is encrypted, saved or sent anywhere, and the screens
// say so. The real vault is lib/session.js.
import { TYPES } from '../model/items.js';
import { VaultError } from '../crypto/errors.js';

const login = (id, name, username, uri, extra = {}) => ({
  id, type: TYPES.login, name, notes: '', favorite: false, folderId: null, fields: [], deletedDate: null, editable: true, unreadable: null,
  revisionDate: '2026-11-20T09:12:00Z', login: { username, password: 'Rk7!pQz2-mVx9_Lt4wsa', totp: '', uris: uri ? [{ uri, match: null }] : [] }, ...extra,
});

function seed() {
  const folders = [{ id: 'f-studio', name: 'Studio' }, { id: 'f-sites', name: 'Suppliers' }, { id: 'f-home', name: 'Personal' }];
  const items = [
    login('s1', 'Town planning portal', 'camille.roux@example.org', 'https://permits.example.org', { favorite: true, folderId: 'f-studio',
      login: { username: 'camille.roux@example.org', password: 'Vn4$tR8-qLm2_Zc7pdx', totp: 'JBSWY3DPEHPK3PXP', uris: [{ uri: 'https://permits.example.org', match: null }] },
      notes: 'One account for the whole studio until the portal offers more.\nThe confirmation letter is in Drive, under Studio/Admin.',
      fields: [{ type: 0, name: 'Office number', value: 'AR-20417', linkedId: null }, { type: 1, name: 'Recovery answer', value: 'blue-harbour', linkedId: null }] }),
    login('s2', 'Timber supplier', 'orders@example.org', 'https://shop.example.com/login', { folderId: 'f-sites',
      history: [{ password: 'Old-Timber-2025', lastUsedDate: '2026-06-02T08:00:00Z' }], attachments: [{ id: 'a-1', name: 'Account terms.pdf', size: 184320 }] }),
    login('s3', 'Printing service', 'studio@example.org', 'https://print.example.net', { folderId: 'f-sites' }),
    login('s4', 'Office Wi-Fi', '', '', { folderId: 'f-studio' }),
    login('s5', 'Software licences', 'it@example.org', 'https://licences.example.com', { favorite: true, folderId: 'f-studio' }),
    login('s6', 'Railway account', 'camille.roux@example.org', 'https://trains.example.org', { folderId: 'f-home' }),
    login('s7', 'Old file server', 'admin', '', { deletedDate: '2026-11-12T08:00:00Z' }),
    { id: 'c1', type: TYPES.card, name: 'Studio card', notes: '', favorite: false, folderId: 'f-studio', fields: [], deletedDate: null, editable: true, unreadable: null, revisionDate: '2026-10-02T14:00:00Z',
      card: { cardholderName: 'Camille Roux', brand: 'Visa', number: '4111111111111111', expMonth: '8', expYear: '2029', code: '123' } },
    { id: 'i1', type: TYPES.identity, name: 'Camille Roux', notes: '', favorite: false, folderId: 'f-home', fields: [], deletedDate: null, editable: true, unreadable: null, revisionDate: '2026-09-18T10:30:00Z',
      identity: { title: '', firstName: 'Camille', middleName: '', lastName: 'Roux', username: '', company: 'Atelier Example', email: 'camille.roux@example.org', phone: '+33 1 23 45 67 89',
        address1: '12 rue des Exemples', address2: '', address3: '', city: 'Nantes', state: '', postalCode: '44000', country: 'France', ssn: '', passportNumber: '00AA00000', licenseNumber: '' } },
    { id: 'n1', type: TYPES.note, name: 'Alarm and keys', notes: 'The alarm code changes on the first Monday of the month.\n\nSpare keys: one with Hugo, one in the safe of the meeting room.\nLast person out checks the back door and the model workshop windows.',
      favorite: false, folderId: 'f-studio', fields: [], deletedDate: null, editable: true, unreadable: null, revisionDate: '2026-11-03T17:45:00Z' },
  ];
  return { folders, items };
}

const copy = (value) => JSON.parse(JSON.stringify(value));

export function sampleVault({ state = 'locked' } = {}) {
  const files = new Map();
  let status = state;
  let data = seed();
  let n = 0;
  const open = () => copy(data);
  const change = (id, next) => { data.items = data.items.map((i) => (i.id === id ? next(i) : i)); return open(); };
  return {
    sample: true,
    status: async () => ({ state: status, email: 'camille.roux@example.org' }),
    async create(password) { if (!password) throw new VaultError('integrity'); status = 'locked'; data = { folders: [], items: [] }; status = 'open'; return open(); },
    async unlock(password) { if (!password) throw new VaultError('integrity'); status = 'open'; return open(); },
    lock() { status = 'locked'; },
    refresh: async () => null,
    async importItems(items) {
      for (const name of [...new Set(items.map((i) => i.folder).filter(Boolean))]) {
        if (!data.folders.some((f) => f.name === name)) data.folders.push({ id: `f-new-${++n}`, name });
      }
      data.items.push(...items.map((i) => ({ ...i, id: `new-${++n}`, folderId: data.folders.find((f) => f.name === i.folder)?.id ?? null, editable: true, unreadable: null, deletedDate: null, revisionDate: new Date().toISOString(), attachments: [] })));
      return { ...open(), added: items.length, tooLong: [] };
    },
    async exportAll() { return { text: '{ "sample": true }', count: data.items.filter((i) => !i.deletedDate).length, left: 0 }; },
    async attach(item, { name, bytes }) {
      const id = `a-${++n}`;
      files.set(id, bytes);
      return change(item.id, (i) => ({ ...i, attachments: [...(i.attachments ?? []), { id, name, size: bytes.length }] }));
    },
    removeAttachment: async (item, id) => change(item.id, (i) => ({ ...i, attachments: (i.attachments ?? []).filter((a) => a.id !== id) })),
    download: async (item, file) => files.get(file.id) ?? new TextEncoder().encode('An invented file.\n'),
    async destroy() { status = 'none'; data = { folders: [], items: [] }; },
    account: async () => ({ email: 'camille.roux@example.org', address: 'camille.roux@example.org', iterations: 600000, twoStep: false }),
    async changePassword() { status = 'locked'; },
    async changeAddress() { status = 'locked'; },
    prepareTwoStep: async () => ({ key: 'JBSWY3DPEHPK3PXPJBSWY3DPEHPK3PXP', token: '', hash: '' }),
    enableTwoStep: async () => 'an invented recovery code',
    async disableTwoStep() {},
    recoveryCode: async () => 'an invented recovery code',
    async checkMaster() {},
    async save(item) {
      const saved = { ...copy(item), id: item.id ?? `new-${(n += 1)}`, revisionDate: new Date().toISOString(), deletedDate: item.deletedDate ?? null, editable: true, unreadable: null };
      data.items = item.id ? data.items.map((i) => (i.id === item.id ? saved : i)) : [...data.items, saved];
      return { ...open(), id: saved.id };
    },
    trash: async (id) => change(id, (i) => ({ ...i, deletedDate: new Date().toISOString() })),
    restore: async (id) => change(id, (i) => ({ ...i, deletedDate: null })),
    async remove(id) { data.items = data.items.filter((i) => i.id !== id); return open(); },
    async saveFolder(name, id) {
      if (id) data.folders = data.folders.map((f) => (f.id === id ? { ...f, name } : f));
      else data.folders = [...data.folders, { id: `folder-${(n += 1)}`, name }];
      return open();
    },
    async removeFolder(id) {
      data.folders = data.folders.filter((f) => f.id !== id);
      data.items = data.items.map((i) => (i.folderId === id ? { ...i, folderId: null } : i));
      return open();
    },
  };
}
