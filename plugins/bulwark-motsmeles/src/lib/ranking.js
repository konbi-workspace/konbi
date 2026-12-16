// The rankings, kept by the server (admin_games.py in the stack) so everyone's times meet.
const CREDENTIAL = 'service';

async function base(api) {
  let list = [];
  try { list = await api.proxy.accounts(); } catch { return null; }
  const a = Array.isArray(list) ? list.find((x) => x.credentialId === CREDENTIAL) : null;
  return a?.connected && a.origin ? String(a.origin).replace(/\/+$/, '') : null;
}

async function call(api, game, method, day, body) {
  const origin = await base(api);
  if (!origin) return null;
  const res = await api.proxy.fetch(CREDENTIAL, `${origin}/account/games/${game}${method === 'GET' ? `?day=${encodeURIComponent(day)}` : ''}`, {
    method, responseType: 'text', ...(body ? { headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) } : {}),
  });
  if (!res || res.proxyError || res.status >= 400) return null;
  try { return JSON.parse(res.body); } catch { return null; }
}

/** A game's {ranking, overall} for a day, or null when the server can't be reached. */
export const board = (api, game, day) => call(api, game, 'GET', day);

/** Gives one's finish to the server; answers the same as board(). */
export const submit = (api, game, day, seconds) => call(api, game, 'POST', day, { day, seconds });
