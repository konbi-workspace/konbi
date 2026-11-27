// "Add to Drive" (SPEC F10): copies originals into the person's Drive, folder Photos/.
// Photos has its own SFTPGo key (credential "sftpgo", given automatically like the
// Immich one), so Drive's key is never touched.

import { MAX_BUFFERED_BYTES } from './immich.js';

export const DRIVE_CREDENTIAL = 'sftpgo';
export const DRIVE_FOLDER = '/Photos';

/** "a.jpg" taken -> "a (2).jpg", "a (3).jpg"… */
export function freeName(name, taken) {
  if (!taken.has(name)) return name;
  const m = /^(.*?)(\.[^.]*)?$/.exec(name);
  for (let i = 2; ; i++) {
    const n = `${m[1]} (${i})${m[2] || ''}`;
    if (!taken.has(n)) return n;
  }
}

export async function driveOrigin(api) {
  let list = [];
  try { list = await api.proxy.accounts(); } catch { return null; }
  const a = Array.isArray(list) ? list.find((x) => x.credentialId === DRIVE_CREDENTIAL) : null;
  return a?.connected && a.origin ? a.origin : null;
}

async function sftpgo(api, url, init) {
  const res = await api.proxy.fetch(DRIVE_CREDENTIAL, url, { responseType: 'text', ...init });
  if (res?.proxyError) throw new Error(res.proxyError);
  if (!res || res.status >= 400) {
    let msg = `HTTP ${res?.status}`;
    try { const b = JSON.parse(res.body); msg = [b.message, b.error].filter(Boolean).join(': ') || msg; } catch { /* keep */ }
    const e = new Error(msg); e.status = res?.status; throw e;
  }
  return res;
}

/** Copies the assets' originals to Drive. Returns { saved, tooLarge, folder }. */
export async function addToDrive(api, immich, ids, { onProgress, folder = DRIVE_FOLDER } = {}) {
  const origin = await driveOrigin(api);
  if (!origin) { const e = new Error('no_drive'); e.code = 'no_drive'; throw e; }
  const base = `${origin}/api/v2/user`;
  await sftpgo(api, `${base}/dirs?path=${encodeURIComponent(folder)}&mkdir_parents=true`, { method: 'POST' }).catch((e) => { if (e.status !== 400 && e.status !== 409) throw e; });
  const listing = await sftpgo(api, `${base}/dirs?path=${encodeURIComponent(folder)}`, { method: 'GET' });
  let entries = [];
  try { entries = JSON.parse(listing.body) || []; } catch { /* empty */ }
  const taken = new Set(entries.map((e) => e.name));
  let saved = 0; const tooLarge = [];
  for (let i = 0; i < ids.length; i++) {
    onProgress?.({ done: i, total: ids.length });
    const info = await immich.asset(ids[i]);
    const size = Number(info?.exifInfo?.fileSizeInByte) || 0;
    if (size > MAX_BUFFERED_BYTES) { tooLarge.push(info.originalFileName); continue; }
    const bytes = await immich.original(ids[i]);
    const name = freeName(String(info.originalFileName || `${ids[i]}.jpg`).replace(/[\\/]/g, '_'), taken);
    taken.add(name);
    await sftpgo(api, `${base}/files/upload?path=${encodeURIComponent(`${folder}/${name}`)}&mkdir_parents=true`, {
      method: 'POST', headers: { 'Content-Type': 'application/octet-stream' }, body: bytes,
    });
    saved++;
  }
  onProgress?.({ done: ids.length, total: ids.length });
  return { saved, tooLarge, folder };
}
