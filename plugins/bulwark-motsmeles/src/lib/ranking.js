// The day's ranking, kept by the server (admin_games.py in the stack) so everyone's times meet.
const CREDENTIAL = 'service';

async function base(api) {
  let list = [];
  try { list = await api.proxy.accounts(); } catch { return null; }
  const a = Array.isArray(list) ? list.find((x) => x.credentialId === CREDENTIAL) : null;
  return a?.connected && a.origin ? String(a.origin).replace(/\/+$/, '') : null;
}

async function call(api, method, day, body) {
  const origin = await base(api);
  if (!origin) return null;
  const res = await api.proxy.fetch(CREDENTIAL, `${origin}/account/games/wordsearch${method === 'GET' ? `?day=${encodeURIComponent(day)}` : ''}`, {
    method, responseType: 'text', ...(body ? { headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) } : {}),
  });
  if (!res || res.proxyError || res.status >= 400) return null;
  try { return JSON.parse(res.body).ranking; } catch { return null; }
}

/** The ranking [{name, seconds, you}] of a day, or null when the server can't be reached. */
export const ranking = (api, day) => call(api, 'GET', day);

/** Gives one's finish to the server; answers the ranking. */
export const submit = (api, day, seconds) => call(api, 'POST', day, { day, seconds });
