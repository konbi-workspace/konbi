// Immich API through Bulwark's proxy (user credential "immich": each person's key,
// given automatically by konbi's provisioning service). The key never reaches the browser.

export { CREDENTIAL } from './connection.js';
import { CREDENTIAL } from './connection.js';
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

/** Largest upload the proxy takes in one request (Bulwark: 100 MB). */
export const MAX_UPLOAD_BYTES = 100 * 1024 * 1024;
/** Largest download the proxy buffers (Bulwark: 25 MB). */
export const MAX_BUFFERED_BYTES = 25 * 1024 * 1024;
/** The Immich major this plugin speaks. */
export const API_MAJOR = 3;

export class ImmichError extends Error {
  constructor(message, status, code) { super(message); this.status = status; this.code = code; }
}

/** Query string from an object; skips undefined, null and ''. */
export function query(params = {}) {
  const q = Object.entries(params).filter(([, v]) => v !== undefined && v !== null && v !== '')
    .map(([k, v]) => `${encodeURIComponent(k)}=${encodeURIComponent(String(v))}`).join('&');
  return q ? `?${q}` : '';
}

/**
 * Which assets a timeline shows. view: 'photos' | 'favorites' | 'archive' | 'trash',
 * plus albumId or personId. Immich's timeline takes these as query parameters.
 */
export function timelineParams({ view = 'photos', albumId, personId } = {}) {
  const p = { order: 'desc' };
  if (albumId) p.albumId = albumId;
  else if (personId) { p.personId = personId; p.visibility = 'timeline'; }
  else if (view === 'favorites') { p.isFavorite = true; p.visibility = 'timeline'; }
  else if (view === 'archive') p.visibility = 'archive';
  else if (view === 'trash') p.isTrashed = true;
  else p.visibility = 'timeline';
  return p;
}

export function createImmich(api, base, { onWait } = {}) {
  const root = String(base || '').replace(/\/+$/, '') + '/api';
  async function request(path, { method = 'GET', body, raw, contentType, responseType = 'json', signal } = {}) {
    for (let attempt = 0; ; attempt++) {
      const init = { method, responseType, signal };
      if (raw !== undefined) { init.body = raw; init.headers = { 'Content-Type': contentType }; }
      else if (body !== undefined) { init.body = JSON.stringify(body); init.headers = { 'Content-Type': 'application/json' }; }
      let res;
      try { res = await api.proxy.fetch(CREDENTIAL, root + path, init); }
      catch (err) { if (signal?.aborted) throw err; throw new ImmichError(String(err?.message || err), 0, 'network'); }
      const limited = res?.status === 429 || res?.proxyError === 'rate_limited';
      if (limited && attempt < 5) {
        const wait = Math.min(15, Number(res.retryAfter) || 2) * 1000;
        onWait?.(wait);
        await sleep(wait);
        continue;
      }
      if (res?.proxyError) throw new ImmichError(res.proxyError, res.status, res.proxyError);
      if (!res || res.status >= 400) {
        let message = `HTTP ${res?.status}`;
        try { const b = typeof res.body === 'string' ? JSON.parse(res.body) : res.body; if (b?.message) message = Array.isArray(b.message) ? b.message.join(', ') : b.message; } catch { /* keep */ }
        throw new ImmichError(message, res?.status, res?.status === 401 ? 'auth' : 'http');
      }
      if (responseType === 'json') {
        if (res.status === 204) return null;
        return typeof res.body === 'string' ? (res.body ? JSON.parse(res.body) : null) : res.body;
      }
      return res.body instanceof Uint8Array ? res.body : new Uint8Array(res.body ?? new ArrayBuffer(0));
    }
  }
  const bytes = (path, signal) => request(path, { responseType: 'arraybuffer', signal });
  return {
    request,
    // server
    version: () => request('/server/version'),
    me: () => request('/users/me'),
    users: () => request('/users'),
    // timeline
    buckets: (opts) => request(`/timeline/buckets${query(timelineParams(opts))}`),
    bucket: (timeBucket, opts) => request(`/timeline/bucket${query({ ...timelineParams(opts), timeBucket })}`),
    // assets
    asset: (id) => request(`/assets/${id}`),
    thumbnail: (id, size = 'thumbnail', signal) => bytes(`/assets/${id}/thumbnail?size=${size}`, signal),
    video: (id, signal) => bytes(`/assets/${id}/video/playback`, signal),
    original: (id, signal) => bytes(`/assets/${id}/original`, signal),
    update: (ids, changes) => request('/assets', { method: 'PUT', body: { ids, ...changes } }),
    updateOne: (id, changes) => request(`/assets/${id}`, { method: 'PUT', body: changes }),
    remove: (ids, force = false) => request('/assets', { method: 'DELETE', body: { ids, force } }),
    restore: (ids) => request('/trash/restore/assets', { method: 'POST', body: { ids } }),
    emptyTrash: () => request('/trash/empty', { method: 'POST' }),
    uploadCheck: (assets) => request('/assets/bulk-upload-check', { method: 'POST', body: { assets } }),
    upload: (raw, contentType) => request('/assets', { method: 'POST', raw, contentType }),
    archive: (assetIds) => request('/download/archive', { method: 'POST', body: { assetIds }, responseType: 'arraybuffer' }),
    downloadInfo: (assetIds) => request('/download/info', { method: 'POST', body: { assetIds } }),
    // albums
    albums: (shared) => request(`/albums${query({ shared })}`),
    album: (id) => request(`/albums/${id}?withoutAssets=true`),
    createAlbum: (albumName, assetIds = [], description = '') => request('/albums', { method: 'POST', body: { albumName, assetIds, ...(description ? { description } : {}) } }),
    updateAlbum: (id, changes) => request(`/albums/${id}`, { method: 'PATCH', body: changes }),
    deleteAlbum: (id) => request(`/albums/${id}`, { method: 'DELETE' }),
    addToAlbum: (id, ids) => request(`/albums/${id}/assets`, { method: 'PUT', body: { ids } }),
    removeFromAlbum: (id, ids) => request(`/albums/${id}/assets`, { method: 'DELETE', body: { ids } }),
    shareAlbum: (id, albumUsers) => request(`/albums/${id}/users`, { method: 'PUT', body: { albumUsers } }),
    unshareAlbum: (id, userId) => request(`/albums/${id}/user/${userId}`, { method: 'DELETE' }),
    // shared links
    links: () => request('/shared-links'),
    createLink: (body) => request('/shared-links', { method: 'POST', body }),
    updateLink: (id, body) => request(`/shared-links/${id}`, { method: 'PATCH', body }),
    deleteLink: (id) => request(`/shared-links/${id}`, { method: 'DELETE' }),
    // what this server does ({ facialRecognition, ... })
    features: () => request('/server/features'),
    // people, places, search, memories
    people: () => request('/people?withHidden=false&size=500'),
    person: (id) => request(`/people/${id}`),
    personThumb: (id, signal) => bytes(`/people/${id}/thumbnail`, signal),
    updatePerson: (id, changes) => request(`/people/${id}`, { method: 'PUT', body: changes }),
    mergePeople: (id, ids) => request(`/people/${id}/merge`, { method: 'POST', body: { ids } }),
    cities: () => request('/search/cities'),
    smartSearch: (body) => request('/search/smart', { method: 'POST', body: { size: 100, ...body } }),
    metadataSearch: (body) => request('/search/metadata', { method: 'POST', body: { size: 100, ...body } }),
    suggestions: (type, extra) => request(`/search/suggestions${query({ type, ...extra })}`),
    memories: (forDate) => request(`/memories${query({ for: forDate })}`),
  };
}

/** A bucket's columns (Immich sends arrays per field) as one object per asset. */
export function bucketAssets(b) {
  const ids = b?.id || [];
  return ids.map((id, i) => ({
    id, ratio: Number(b.ratio?.[i]) || 1, isImage: b.isImage?.[i] !== false, isFavorite: !!b.isFavorite?.[i],
    isTrashed: !!b.isTrashed?.[i], date: b.fileCreatedAt?.[i] || null, duration: b.duration?.[i] || null,
  }));
}

/** An AssetResponseDto (search, album) as a grid item. */
export function toItem(a) {
  const w = Number(a?.exifInfo?.exifImageWidth) || Number(a?.width) || 0;
  const hgt = Number(a?.exifInfo?.exifImageHeight) || Number(a?.height) || 0;
  let ratio = w && hgt ? w / hgt : 1;
  const o = String(a?.exifInfo?.orientation ?? '');
  if (['5', '6', '7', '8'].includes(o)) ratio = 1 / ratio;
  return {
    id: a.id, ratio, isImage: a.type !== 'VIDEO', isFavorite: !!a.isFavorite, isTrashed: !!a.isTrashed,
    date: a.fileCreatedAt || a.localDateTime || null, duration: a.duration && a.duration !== '0:00:00.00000' ? a.duration : null,
  };
}

/** "3.4.2" -> true when the major is the one this plugin speaks. */
export function supportedVersion(v) {
  return Number(v?.major) === API_MAJOR;
}
