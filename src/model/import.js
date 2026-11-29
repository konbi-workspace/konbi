// Reading other password managers' exports, in the browser (SPEC 9, M3). Each reader
// gives { format, folders: [name], items: [plain item with `folder`], skipped: [reason] }.
// Nothing here talks to a server.
import { VaultError } from '../crypto/errors.js';
import { parseCsv } from './csv.js';
import { SECTION_FIELDS, TYPES } from './items.js';
import { hostOf } from './list.js';

export const MAX_IMPORT_BYTES = 10 * 1024 * 1024;

const text = (value) => (value === null || value === undefined ? '' : String(value));
const section = (names, from = {}) => Object.fromEntries(names.map((n) => [n, text(from?.[n])]));

function item(type, name, extra = {}) {
  return { type, name: name || '—', notes: '', favorite: false, reprompt: 0, folder: null, fields: [], history: [], ...extra };
}

function login(name, { username = '', password = '', totp = '', uris = [], ...extra } = {}) {
  const list = uris.map((u) => (typeof u === 'string' ? { uri: u, match: null } : u)).filter((u) => u.uri);
  return item(TYPES.login, name || hostOf(list[0]?.uri) || username, {
    login: { username, password, totp, uris: list }, ...extra,
  });
}

/** Bitwarden's JSON, already opened: the unencrypted form. */
export function fromBitwarden(data) {
  if (!data || !Array.isArray(data.items)) throw new VaultError('format', 'not an export');
  const folderNames = new Map((data.folders ?? []).map((f) => [f.id, text(f.name)]));
  const items = [];
  const skipped = [];
  for (const raw of data.items) {
    const name = text(raw?.name);
    if (!Object.values(TYPES).includes(raw?.type)) { skipped.push({ name, reason: 'type' }); continue; }
    if (raw.deletedDate) { skipped.push({ name, reason: 'trashed' }); continue; }
    const out = item(raw.type, name, {
      notes: text(raw.notes), favorite: !!raw.favorite, reprompt: raw.reprompt === 1 ? 1 : 0,
      folder: folderNames.get(raw.folderId) || null,
      fields: (raw.fields ?? []).map((f) => ({ type: [0, 1, 2, 3].includes(f.type) ? f.type : 0, name: text(f.name), value: text(f.value), linkedId: f.linkedId ?? null })),
      history: (raw.passwordHistory ?? []).filter((h) => h?.password).map((h) => ({ password: text(h.password), lastUsedDate: text(h.lastUsedDate) })),
    });
    if (raw.type === TYPES.login) {
      out.login = { ...section(SECTION_FIELDS.login, raw.login), uris: (raw.login?.uris ?? []).filter((u) => u?.uri).map((u) => ({ uri: text(u.uri), match: u.match ?? null })) };
    }
    if (raw.type === TYPES.card) out.card = section(SECTION_FIELDS.card, raw.card);
    if (raw.type === TYPES.identity) out.identity = section(SECTION_FIELDS.identity, raw.identity);
    items.push(out);
  }
  return { format: 'bitwarden', items, skipped };
}

const CSV = [
  {
    format: 'bitwarden-csv', needs: ['type', 'name', 'login_password'],
    read: (r) => {
      const extra = {
        notes: r.notes ?? '', favorite: r.favorite === '1', folder: r.folder || null,
        fields: text(r.fields).split('\n').filter(Boolean).map((line) => {
          const at = line.indexOf(': ');
          return { type: 0, name: at < 0 ? line : line.slice(0, at), value: at < 0 ? '' : line.slice(at + 2), linkedId: null };
        }),
      };
      if (r.type === 'note') return item(TYPES.note, r.name, extra);
      return login(r.name, { ...extra, username: r.login_username, password: r.login_password, totp: r.login_totp, uris: text(r.login_uri).split(',').map((u) => u.trim()) });
    },
  },
  {
    format: 'keepassxc', needs: ['group', 'title', 'username', 'password', 'url', 'notes'],
    read: (r) => {
      // The first part of a group's path is the database's own name.
      const folder = text(r.group).split('/').slice(1).join('/') || null;
      return login(r.title, { username: r.username, password: r.password, totp: r.totp ?? '', uris: [r.url], notes: r.notes, folder });
    },
  },
  {
    format: 'keepass', needs: ['account', 'login name', 'password', 'web site'],
    read: (r) => login(r.account, { username: r['login name'], password: r.password, uris: [r['web site']], notes: r.comments ?? '' }),
  },
  {
    format: 'firefox', needs: ['url', 'username', 'password', 'formactionorigin'],
    read: (r) => (r.url === 'chrome://FirefoxAccounts' ? null : login(hostOf(r.url), { username: r.username, password: r.password, uris: [r.url] })),
  },
  {
    format: 'chrome', needs: ['name', 'url', 'username', 'password'],
    read: (r) => login(r.name, { username: r.username, password: r.password, uris: [r.url], notes: r.note ?? '' }),
  },
];

export function fromCsv(source) {
  const [head, ...rows] = parseCsv(source);
  const names = (head ?? []).map((n) => n.trim().toLowerCase());
  const kind = CSV.find((k) => k.needs.every((n) => names.includes(n)));
  if (!kind) throw new VaultError('format', 'unknown columns');
  const items = [];
  const skipped = [];
  for (const row of rows) {
    const record = Object.fromEntries(names.map((n, i) => [n, row[i] ?? '']));
    const out = kind.read(record);
    if (out) items.push(out); else skipped.push({ name: record.name || record.title || record.url || '', reason: 'type' });
  }
  return { format: kind.format, items, skipped };
}

/**
 * What a chosen file is: a finished reading, or `{ protected: data }` for an export that
 * needs its password first (model/export.js).
 */
export function readImport(source) {
  const trimmed = source.replace(/^﻿/, '').trimStart();
  if (trimmed.startsWith('{')) {
    let data;
    try { data = JSON.parse(trimmed); } catch { throw new VaultError('format', 'not JSON'); }
    if (data.encrypted) {
      if (!data.passwordProtected) throw new VaultError('unsupported', 'an export tied to another account');
      return { protected: data };
    }
    return fromBitwarden(data);
  }
  return fromCsv(source);
}

/** The folder names an import brings, in order. */
export const importFolders = (items) => [...new Set(items.map((i) => i.folder).filter(Boolean))];
