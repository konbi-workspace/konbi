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
