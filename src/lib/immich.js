// Immich API through Bulwark's proxy (user credential "immich": each person's key,
// from "Connect Photos"). The key never reaches the browser.

export { CREDENTIAL } from './connection.js';
import { CREDENTIAL } from './connection.js';
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

export class ImmichError extends Error {
  constructor(message, status, code) { super(message); this.status = status; this.code = code; }
}

export function createImmich(api, base, { onWait } = {}) {
  const root = String(base || '').replace(/\/+$/, '') + '/api';
  async function request(path, { method = 'GET', body, responseType = 'json', signal } = {}) {
    for (let attempt = 0; ; attempt++) {
      const init = { method, responseType, signal };
      if (body !== undefined) { init.body = JSON.stringify(body); init.headers = { 'Content-Type': 'application/json' }; }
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
        try { const b = typeof res.body === 'string' ? JSON.parse(res.body) : res.body; if (b?.message) message = b.message; } catch { /* keep */ }
        throw new ImmichError(message, res?.status, 'http');
      }
      if (responseType === 'json') return typeof res.body === 'string' ? JSON.parse(res.body || 'null') : res.body;
      return res.body instanceof Uint8Array ? res.body : new Uint8Array(res.body ?? new ArrayBuffer(0));
    }
  }
  return {
    request,
    version: () => request('/server/version'),
    buckets: () => request('/timeline/buckets?visibility=timeline&order=desc'),
    bucket: (timeBucket) => request(`/timeline/bucket?visibility=timeline&order=desc&timeBucket=${encodeURIComponent(timeBucket)}`),
    asset: (id) => request(`/assets/${id}`),
    thumbnail: (id, size = 'thumbnail', signal) => request(`/assets/${id}/thumbnail?size=${size}`, { responseType: 'arraybuffer', signal }),
    video: (id, signal) => request(`/assets/${id}/video/playback`, { responseType: 'arraybuffer', signal }),
  };
}

/** A bucket's columns (Immich sends arrays per field) as one object per asset. */
export function bucketAssets(b) {
  const ids = b?.id || [];
  return ids.map((id, i) => ({
    id, ratio: Number(b.ratio?.[i]) || 1, isImage: b.isImage?.[i] !== false, isFavorite: !!b.isFavorite?.[i],
    date: b.fileCreatedAt?.[i] || null, duration: b.duration?.[i] || null,
  }));
}
