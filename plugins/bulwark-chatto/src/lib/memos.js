// Memos (usememos) beside Chat: its REST API through the webmail's plugin proxy, which
// adds the person's token (chat-service/memos.py). Without that key there are no memos.
import { proxyRequest } from './proxy.js';
import { tr } from './i18n.js';

const KEY = 'memos';
const PAGE = 30;

async function origin(api) {
  return (await api.proxy.accounts()).find((a) => a.credentialId === KEY && a.connected)?.origin ?? '';
}
export const hasMemos = async (api) => { try { return !!(await origin(api)); } catch { return false; } };

const query = (values) => Object.entries(values).filter(([, v]) => v !== undefined && v !== '').map(([k, v]) => `${k}=${encodeURIComponent(v)}`).join('&');
const quoted = (text) => JSON.stringify(String(text));

/** Memos' filter for a view of the list: comments are never memos of their own. */
export function filterFor({ view = 'all', tag = '', search = '', me = '', space = '' } = {}) {
  const parts = ['parent == null'];
  if (space) parts.push(`space == ${quoted(space)}`);
  if (view === 'mine') parts.push(`creator == ${quoted(me)}`);
  if (view === 'team') parts.push(`creator != ${quoted(me)}`);
  if (view === 'todo') parts.push('has_incomplete_tasks');
  if (tag) parts.push(`tag in [${quoted(tag)}]`);
  if (search.trim()) parts.push(`content.contains(${quoted(search.trim())})`);
  return parts.join(' && ');
}

const toBase64 = (bytes) => {
  let out = '';
  for (let i = 0; i < bytes.length; i += 0x8000) out += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  return btoa(out);
};

export function memosApi(api) {
  const people = new Map();                               // "users/x" -> promise of its user
  async function call(method, path, body, options = {}) {
    const base = await origin(api);
    if (!base) throw new Error('no-access');
    const res = await proxyRequest(api, KEY, `${base}${path}`, { method, ...(body === undefined ? {} : { body: JSON.stringify(body) }), headers: { 'Content-Type': 'application/json' }, ...options });
    if (!res || res.proxyError || res.status >= 300) throw Object.assign(new Error(res?.proxyError || tr('Memos is unreachable')), { status: res?.status });
    return options.responseType === 'arraybuffer' ? res.body : JSON.parse(res.body || '{}');
  }
  return {
    me: async () => (await call('GET', '/api/auth/me')).user,
    list: ({ view, tag, search, me, space, pageToken } = {}) => call('GET', `/api/memos?${query({ pageSize: PAGE, pageToken, filter: filterFor({ view: view === 'archived' ? 'mine' : view, tag, search, me, space }), orderBy: 'pinned desc, create_time desc', state: view === 'archived' ? 'ARCHIVED' : undefined })}`),
    /** Everything a view holds, in one go (up to 1000): the calendar's dots and a chosen day's memos. */
    all: ({ view, tag, search, me, space } = {}) => call('GET', `/api/memos?${query({ pageSize: 1000, filter: filterFor({ view: view === 'archived' ? 'mine' : view, tag, search, me, space }), orderBy: 'pinned desc, create_time desc', state: view === 'archived' ? 'ARCHIVED' : undefined })}`).then((r) => r.memos ?? []),
    /** Memos' spaces: a team of its own, whose members alone read its SPACE memos. */
    spaces: async () => (await call('GET', '/api/spaces')).spaces ?? [],
    invitations: async (me) => (await call('GET', `/api/${me}/spaceInvitations`)).spaceInvitations ?? [],
    accept: (name) => call('POST', `/api/${name}:accept`, {}),
    decline: (name) => call('POST', `/api/${name}:decline`, {}),
    comments: async (name) => ((await call('GET', `/api/memos?${query({ pageSize: 100, filter: `parent == ${quoted(name)}`, orderBy: 'create_time asc' })}`)).memos ?? []),
    create: (content, visibility = 'PRIVATE', more = {}) => call('POST', '/api/memos', { content, visibility, state: 'NORMAL', ...more }),
    /** `fields` named as Memos names them: content, visibility, pinned, state. */
    update: (name, fields) => call('PATCH', `/api/${name}?updateMask=${Object.keys(fields).join(',')}`, { name, ...fields }),
    remove: (name) => call('DELETE', `/api/${name}`),
    attach: async (memo, file) => call('POST', '/api/attachments', { filename: file.name, type: file.type || 'application/octet-stream', content: toBase64(new Uint8Array(await file.arrayBuffer())), memo }),
    file: (attachment) => call('GET', `/file/${attachment.name}/${encodeURIComponent(attachment.filename)}`, undefined, { responseType: 'arraybuffer' }),
    tags: async (me) => Object.entries((await call('GET', `/api/${me}:getStats`)).tagCounts ?? {}).sort((a, b) => a[0].localeCompare(b[0])),
    user(name) {
      if (!people.has(name)) people.set(name, call('GET', `/api/${name}`).catch(() => ({ name, username: name.split('/')[1] })));
      return people.get(name);
    },
  };
}
