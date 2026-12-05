// A small SFTPGo held in memory, behind proxy.fetch: enough for folders, uploads, reads,
// moves, copies and deletions. `tree`: {path: content | null for a folder}.
const parent = (p) => p.slice(0, p.lastIndexOf('/')) || '/';
const under = (p, top) => p === top || p.startsWith(`${top}/`);
const no = (status) => ({ status, ok: false, headers: {}, body: '{}' });
const yes = (body = '', status = 200) => ({ status, ok: true, headers: {}, body });

export function fakeDrive(tree = {}, { fail = () => 0, mounts = null, shared = null } = {}) {
  const items = new Map([['/', null]]);
  const mkdirs = (p) => { if (!items.has(p)) { mkdirs(parent(p)); items.set(p, null); } };
  for (const [path, content] of Object.entries(tree)) { mkdirs(parent(path)); items.set(path, content === null ? null : new TextEncoder().encode(content)); }
  const subtree = (top) => [...items.keys()].filter((p) => under(p, top));
  const fetch = async (credential, url, init = {}) => {
    const u = new URL(url);
    const method = init.method ?? 'GET';
    if (credential === 'projects') {
      if (u.pathname === '/drive/mounts') return yes(JSON.stringify(mounts ?? []));
      if (u.pathname === '/drive/shared') return yes(JSON.stringify(shared ?? []));
      return no(404);
    }
    const path = u.searchParams.get('path');
    const target = u.searchParams.get('target');
    const what = u.pathname.replace('/api/v2/user/', '');
    const refused = fail(what, method, path, target);
    if (refused) return no(refused);
    if (what === 'shares') return yes([]);
    if (what === 'dirs' && method === 'GET') {
      if (items.get(path) !== null) return no(404);
      return yes([...items].filter(([p]) => p !== '/' && parent(p) === path).map(([p, c]) => ({ name: p.split('/').pop(), mode: c === null ? 2147484141 : 420, size: c?.byteLength ?? 0, last_modified: '2026-12-01T10:00:00Z' })));
    }
    if (what === 'dirs' && method === 'POST') { if (items.has(path)) return no(500); mkdirs(path); return yes('', 201); }
    if (what === 'files/upload') { mkdirs(parent(path)); items.set(path, new Uint8Array(init.body)); return yes('', 201); }
    if (what === 'files' && method === 'GET') return items.get(path) ? yes(items.get(path).slice().buffer) : no(404);
    if ((what === 'files' || what === 'dirs') && method === 'DELETE') { if (!items.has(path)) return no(404); for (const p of subtree(path)) items.delete(p); return yes(); }
    if (what === 'file-actions/move' || what === 'file-actions/copy') {
      if (!items.has(path) || items.get(parent(target)) !== null) return no(404);
      const moved = subtree(path).map((p) => [target + p.slice(path.length), items.get(p), p]);
      if (what.endsWith('move')) for (const [, , old] of moved) items.delete(old);
      for (const [p, c] of moved) items.set(p, c);
      return yes();
    }
    return no(404);
  };
  return {
    fetch,
    items,
    paths: () => [...items.keys()].filter((p) => p !== '/').sort(),
    text: (p) => (items.get(p) ? new TextDecoder().decode(items.get(p)) : items.get(p)),
    handlers: (more = {}) => ({
      'proxy.fetch': fetch,
      'proxy.accounts': async () => [{ credentialId: 'sftpgo', connected: true, origin: 'https://f.example' }, { credentialId: 'projects', connected: true, origin: 'https://k.example' }],
      'config.get': async () => ({}),
      ...more,
    }),
  };
}
