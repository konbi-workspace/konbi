// Tags on photos: konbi's own tags (the list kept by its Drive service, key "tags"), set as
// Immich tags of the same name (key "immich-tags", which reads and sets tags and no more).

const LIST = 'tags';
const IMMICH = 'immich-tags';
export const photoTag = (name) => String(name).trim().replaceAll('/', '-');     // "/" nests tags there

const connected = async (api, id) => (await api.proxy.accounts()).find((a) => a.credentialId === id && a.connected && a.origin);
export const hasTags = async (api) => { try { return !!(await connected(api, LIST) && await connected(api, IMMICH)); } catch { return false; } };

async function call(api, credential, path, method = 'GET', body) {
  const account = await connected(api, credential);
  if (!account) throw new Error('no-access');
  const res = await api.proxy.fetch(credential, String(account.origin).replace(/\/+$/, '') + path,
    { method, responseType: 'text', ...(body ? { body: JSON.stringify(body), headers: { 'Content-Type': 'application/json' } } : {}) });
  if (!res || res.proxyError || res.status >= 300) throw new Error(res?.proxyError || `HTTP ${res?.status}`);
  return JSON.parse(res.body || 'null');
}

/** Every tag of the person, each with its Immich tag (made if it isn't there): [{id, name, color, photoId}]. */
export async function tagsForPhotos(api) {
  const tags = (await call(api, LIST, '/drive/tags'))?.tags ?? [];
  if (!tags.length) return [];
  const made = (await call(api, IMMICH, '/api/tags', 'PUT', { tags: tags.map((t) => photoTag(t.name)) })) ?? [];
  const ids = new Map(made.map((t) => [String(t.value ?? t.name).toLowerCase(), t.id]));
  return tags.map((t) => ({ ...t, photoId: ids.get(photoTag(t.name).toLowerCase()) })).filter((t) => t.photoId);
}

/** The ids of the photos carrying an Immich tag. */
export async function carried(api, photoId) {
  const answer = await call(api, IMMICH, '/api/search/metadata', 'POST', { tagIds: [photoId], size: 1000 });
  return new Set((answer?.assets?.items ?? []).map((a) => a.id));
}

export async function setTag(api, photoId, assetIds, on) {
  const answer = await call(api, IMMICH, `/api/tags/${photoId}/assets`, on ? 'PUT' : 'DELETE', { ids: assetIds });
  // Immich says 200 and refuses photo by photo (someone else's, say); "already so" is fine.
  if (Array.isArray(answer) && answer.some((r) => r.success === false && !['duplicate', 'not_found'].includes(r.error))) throw new Error('refused');
  return answer;
}

export const tagName = async (api, photoId) => (await call(api, IMMICH, `/api/tags/${encodeURIComponent(photoId)}`))?.value ?? '';
