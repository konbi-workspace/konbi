// konbi Projects (SPEC F17): is a folder a project or can it become one, and where are the
// folders of an email's projects. Asked of the konbi server through Bulwark's proxy with
// the "projects" credential; on a server without it, Drive shows nothing about projects.

const CREDENTIAL = 'projects';

/**
 * { folderState(path), folders(), shared(), moveShared(from, to), shrink(path, level, word),
 * shrinkState(job), mounts(), usage(), addMount(body), removeMount(id),
 * shares(), sharePeople(q), shareFolder(path, members), shareAdd(id, members), unshare(id, member),
 * sync(), lookForDevice(), addSyncDevice(id, name), removeSyncDevice(id), addSyncFolder(path), acceptSyncOffer(id, parent), removeSyncFolder(id) }, or null when there is no konbi service. moveShared resolves to '' when
 * moved, else the service's reason; shrink to {job} or {error}.
 */
export async function projectsClient(api) {
  let list = [];
  try { list = await api.proxy.accounts(); } catch { return null; }
  const a = Array.isArray(list) ? list.find((x) => x.credentialId === CREDENTIAL) : null;
  if (!a?.connected || !a.origin) return null;
  const base = String(a.origin).replace(/\/+$/, '');
  const get = async (path) => {
    const res = await api.proxy.fetch(CREDENTIAL, base + path, { method: 'GET', responseType: 'text' });
    if (!res || res.proxyError || res.status >= 400) throw new Error(res?.proxyError || `HTTP ${res?.status}`);
    return JSON.parse(res.body);
  };
  const send = async (method, path, body) => {
    const res = await api.proxy.fetch(CREDENTIAL, base + path, {
      method, headers: { 'Content-Type': 'application/json' }, body: body === undefined ? undefined : JSON.stringify(body), responseType: 'text',
    });
    if (!res || res.proxyError) throw new Error(res?.proxyError || 'no answer');
    let answer = {};
    try { answer = JSON.parse(res.body); } catch { /* not the service's answer */ }
    return res.status < 400 ? answer : { error: String(answer.error || `HTTP ${res.status}`) };
  };
  return {
    folderState: (path) => get(`/project-folder?path=${encodeURIComponent(path)}`),
    folders: () => get('/project-folders'),
    shared: () => get('/drive/shared'),
    // Search by name across Drive (F28): {results: [{path, name, dir, size, modified}], more}.
    search: (q) => get(`/drive/search?q=${encodeURIComponent(q)}`),
    mounts: () => get('/drive/mounts'),
    // The space my files take and may take (F32): {used, quota, files, max_files, photos?}.
    usage: () => get('/drive/usage'),
    // Network folders (F23): {path, fingerprints} when added, else {error}.
    async addMount(mount) {
      const res = await api.proxy.fetch(CREDENTIAL, `${base}/drive/mounts`, {
        method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(mount), responseType: 'text',
      });
      if (!res || res.proxyError) throw new Error(res?.proxyError || 'no answer');
      let body = {};
      try { body = JSON.parse(res.body); } catch { /* not the service's answer */ }
      return res.status < 400 ? body : { error: String(body.error || `HTTP ${res.status}`) };
    },
    async removeMount(id) {
      const res = await api.proxy.fetch(CREDENTIAL, `${base}/drive/mounts/${encodeURIComponent(id)}`, { method: 'DELETE', responseType: 'text' });
      if (!res || res.proxyError) throw new Error(res?.proxyError || 'no answer');
      return res.status < 400;
    },
    // Tags (F42): mine and my groups' ({tags, groups}), those of a folder's content, a tag's items.
    tags: () => get('/drive/tags'),
    tagsIn: (path) => get(`/drive/tags/in?path=${encodeURIComponent(path)}`),
    tagItems: (id) => get(`/drive/tags/items?tag=${encodeURIComponent(id)}`),
    createTag: (body) => send('POST', '/drive/tags', body),
    changeTag: (id, body) => send('POST', `/drive/tags/${encodeURIComponent(id)}`, body),
    deleteTag: (id) => send('DELETE', `/drive/tags/${encodeURIComponent(id)}`),
    applyTags: (body) => send('POST', '/drive/tags/apply', body),
    tagMoved: (from, to) => send('POST', '/drive/tags/moved', { from, to }),
    // Folders shared with people of the directory (F34): {owned, received}; people and groups to
    // pick (q); each change answers {id} or {error}.
    shares: () => get('/drive/shares'),
    sharePeople: (q) => get(`/drive/shares/people?q=${encodeURIComponent(q)}`),
    shareFolder: (path, members) => send('POST', '/drive/shares', { path, members }),
    shareAdd: (id, members) => send('POST', `/drive/shares/${encodeURIComponent(id)}`, { members }),
    unshare: (id, member) => send('DELETE', `/drive/shares/${encodeURIComponent(id)}${member ? `?member=${encodeURIComponent(member)}` : ''}`),
    // Sync with my devices (F33): the server's state, or {error} from the service.
    sync: () => get('/drive/sync'),
    syncPaths: () => get('/drive/sync/paths'),
    sitePaths: () => get('/drive/sites'),
    lookForDevice: () => send('POST', '/drive/sync/look', {}),
    addSyncDevice: (id, name) => send('POST', '/drive/sync/devices', { id, name }),
    removeSyncDevice: (id) => send('DELETE', `/drive/sync/devices/${encodeURIComponent(id)}`),
    acceptSyncOffer: (id, parent) => send('POST', '/drive/sync/offers', { id, parent }),
    addSyncFolder: (path) => send('POST', '/drive/sync/folders', { path }),
    removeSyncFolder: (id) => send('DELETE', `/drive/sync/folders/${encodeURIComponent(id)}`),
    async shrink(path, level, word) {
      const res = await api.proxy.fetch(CREDENTIAL, `${base}/drive/shrink`, {
        method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ path, level, word }), responseType: 'text',
      });
      if (!res || res.proxyError) throw new Error(res?.proxyError || 'no answer');
      let body = {};
      try { body = JSON.parse(res.body); } catch { /* not the service's answer */ }
      return res.status < 400 ? body : { error: String(body.error || `HTTP ${res.status}`) };
    },
    shrinkState: (job) => get(`/drive/shrink/${encodeURIComponent(job)}`),
    // A PDF sent and returned smaller, nothing saved (F53): {data} or {error}.
    async shrinkFile(data, level) {
      const res = await api.proxy.fetch(CREDENTIAL, `${base}/drive/shrink-file?level=${level}`, {
        method: 'POST', headers: { 'Content-Type': 'application/pdf' }, body: data, responseType: 'arraybuffer',
      });
      if (!res || res.proxyError) throw new Error(res?.proxyError || 'no answer');
      if (res.status < 400) return { data: res.body };
      let answer = {};
      try { answer = JSON.parse(new TextDecoder().decode(res.body)); } catch { /* not the service's answer */ }
      return { error: String(answer.error || `HTTP ${res.status}`) };
    },
    async moveShared(from, to) {
      const res = await api.proxy.fetch(CREDENTIAL, `${base}/drive/move`, {
        method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ from, to }), responseType: 'text',
      });
      if (!res || res.proxyError) throw new Error(res?.proxyError || 'no answer');
      if (res.status < 400) return '';
      let reason = '';
      try { reason = JSON.parse(res.body).error; } catch { /* not the service's answer */ }
      return String(reason || `HTTP ${res.status}`);
    },
  };
}

/** The projects an email is in (its tags "$label:p-…") whose folder I can see. */
export function emailProjects(folders, keywords) {
  const tags = new Set(keywords || []);
  return (folders || []).filter((p) => p.path && tags.has(`$label:${p.tag}`));
}

/** Is `path` the folder `top`, or inside it? */
export const isInside = (path, top) => path === top || path.startsWith(`${top}/`);

/** The Projects app's page that makes a project from a folder. */
export const createPath = (path) => `new/folder/${String(path).replace(/^\/+/, '')}`;
