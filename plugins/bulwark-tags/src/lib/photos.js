// A photo carries a tag as an Immich tag of the same name. Every tag is made in Photos too, so
// that Photos can set it; the panel has its own Immich key ("tags/immich"), for tags only.

const CREDENTIAL = 'immich';
export const photoTag = (tag) => tag.name.trim().replaceAll('/', '-');      // "/" nests tags there

async function immich(api) {
  const a = (await api.proxy.accounts()).find((x) => x.credentialId === CREDENTIAL && x.connected);
  if (!a?.origin) return null;
  const root = `${String(a.origin).replace(/\/+$/, '')}/api`;
  return async (path, method = 'GET', body, responseType = 'text') => {
    const res = await api.proxy.fetch(CREDENTIAL, root + path, { method, responseType, ...(body ? { body: JSON.stringify(body), headers: { 'Content-Type': 'application/json' } } : {}) });
    if (!res || res.proxyError || res.status >= 300) throw new Error(res?.proxyError || `HTTP ${res?.status}`);
    return responseType === 'text' ? JSON.parse(res.body || 'null') : res.body;
  };
}

export async function offerInPhotos(api, tags) {
  try {
    const call = await immich(api);
    if (call && tags.length) await call('/tags', 'PUT', { tags: tags.map(photoTag) });
  } catch { /* Photos stays as it is */ }
}

export async function photosOf(api, tag) {
  const call = await immich(api);
  if (!call) return [];
  const wanted = photoTag(tag).toLowerCase();
  const found = ((await call('/tags')) ?? []).find((t) => String(t.value ?? t.name).toLowerCase() === wanted);
  if (!found) return [];
  const answer = await call('/search/metadata', 'POST', { tagIds: [found.id], size: 60, order: 'desc' });
  return (answer?.assets?.items ?? []).map((x) => ({ id: x.id, name: x.originalFileName, at: x.fileCreatedAt, tagId: found.id }));
}

/** A thumbnail as an address the frame can show, or null. */
export async function thumbnail(api, id) {
  const call = await immich(api);
  const bytes = call && await call(`/assets/${id}/thumbnail`, 'GET', undefined, 'arraybuffer').catch(() => null);
  return bytes ? URL.createObjectURL(new Blob([bytes], { type: 'image/webp' })) : null;
}
