// Photos published to Memos (the stack's Memos, through the webmail's plugin proxy, which
// adds the person's token from chat-service). Without that key there is no button. A memo
// holds Immich's preview of each (a JPEG about 1440 px wide; a video's is a still).
import { attachName } from './mail.js';

const KEY = 'memos';
export const MEMO_PHOTOS = 10;

async function origin(api) {
  const found = (await api.proxy.accounts()).find((a) => a.credentialId === KEY && a.connected);
  return String(found?.origin ?? '').replace(/\/+$/, '');
}
export const hasMemos = async (api) => { try { return !!(await origin(api)); } catch { return false; } };

const toBase64 = (bytes) => {
  const all = new Uint8Array(bytes);
  let out = '';
  for (let i = 0; i < all.length; i += 0x8000) out += String.fromCharCode(...all.subarray(i, i + 0x8000));
  return btoa(out);
};

/** One private memo with these photos. A memo whose pictures can't all be added is removed. */
export async function publishPhotos(api, immich, ids) {
  const base = await origin(api);
  if (!base) throw new Error('no-access');
  const call = async (method, path, body) => {
    const res = await api.proxy.fetch(KEY, `${base}${path}`, { method, headers: { 'content-type': 'application/json' }, ...(body ? { body: JSON.stringify(body) } : {}) });
    if (!res || res.proxyError || res.status >= 300) throw new Error('memos');
    return JSON.parse(res.body || '{}');
  };
  const some = ids.slice(0, MEMO_PHOTOS);
  const names = [];
  for (const id of some) names.push(attachName((await immich.asset(id)).originalFileName, true));
  const memo = await call('POST', '/api/memos', { content: `${names.join(', ')}\n\n#photos`, visibility: 'PRIVATE', state: 'NORMAL' });
  try {
    for (let i = 0; i < some.length; i++) {
      await call('POST', '/api/attachments', { filename: names[i], type: 'image/jpeg', content: toBase64(await immich.thumbnail(some[i], 'preview')), memo: memo.name });
    }
  } catch (error) {
    await call('DELETE', `/api/${memo.name}`).catch(() => {});
    throw error;
  }
  return some.length;
}
