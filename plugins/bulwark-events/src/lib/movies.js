// The week's films, from the server (admin_services.py in the stack, which holds the TMDB key).
const CREDENTIAL = 'service';

const day = (d) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;

/** A cinema week in France: Wednesday to Tuesday, the one that holds `now`. */
export function cinemaWeek(now = new Date()) {
  const back = (now.getDay() + 4) % 7;                   // Wednesday = 0
  const from = new Date(now.getFullYear(), now.getMonth(), now.getDate() - back);
  return { from: day(from), to: day(new Date(from.getFullYear(), from.getMonth(), from.getDate() + 6)) };
}

/** {configured, movies}, or null when the server can't be reached with the account's key. */
export async function weekMovies(api, now = new Date()) {
  let list = [];
  try { list = await api.proxy.accounts(); } catch { return null; }
  const a = Array.isArray(list) ? list.find((x) => x.credentialId === CREDENTIAL) : null;
  if (!a?.connected || !a.origin) return null;
  const { from, to } = cinemaWeek(now);
  const res = await api.proxy.fetch(CREDENTIAL, `${String(a.origin).replace(/\/+$/, '')}/account/movies?from=${from}&to=${to}`, { method: 'GET', responseType: 'text' });
  if (!res || res.proxyError || res.status >= 400) return null;
  try { return JSON.parse(res.body); } catch { return null; }
}

// A poster comes from the server as base64 (the page takes no image from elsewhere) and is shown from memory.
const posters = new Map();                       // path -> promise of a blob: address, or null
let running = 0; const waiting = [];
const next = () => { while (running < 3 && waiting.length) { const go = waiting.shift(); running += 1; go().finally(() => { running -= 1; next(); }); } };

export function posterUrl(api, path) {
  if (!/^\/[A-Za-z0-9_-]{5,60}\.jpg$/.test(path || '')) return Promise.resolve(null);
  if (!posters.has(path)) {
    posters.set(path, new Promise((done) => {
      waiting.push(async () => {
        try {
          const list = await api.proxy.accounts();
          const a = Array.isArray(list) ? list.find((x) => x.credentialId === CREDENTIAL) : null;
          if (!a?.connected || !a.origin) return done(null);
          const res = await api.proxy.fetch(CREDENTIAL, `${String(a.origin).replace(/\/+$/, '')}/account/movies/poster?path=${encodeURIComponent(path)}`, { method: 'GET', responseType: 'text' });
          if (!res || res.proxyError || res.status >= 400) return done(null);
          const { type, data } = JSON.parse(res.body);
          done(type === 'image/jpeg' ? URL.createObjectURL(new Blob([Uint8Array.from(atob(data), (c) => c.charCodeAt(0))], { type })) : null);
        } catch { done(null); }
      });
      next();
    }).then((url) => { if (!url) posters.delete(path); return url; }));
  }
  return posters.get(path);
}
