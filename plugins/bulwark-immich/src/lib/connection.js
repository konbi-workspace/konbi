// "Connect Photos": each person connects their own Immich account (SPEC F1).
// Same flow as Drive's: the host approves the server, the plugin opens konbi's
// /konbi-connect/approve page (behind Authelia), the person clicks Allow, and the
// plugin polls until Bulwark's proxy has captured the key. The plugin never sees it.

export const CREDENTIAL = 'immich';
export const FLOW_PATH = '/konbi-connect';
export const POLL_MS = 2000;
export const POLL_TIMEOUT_MS = 10 * 60 * 1000;

export class ConnectError extends Error {
  constructor(code) { super(code); this.code = code; }
}

export function originOf(value) {
  try {
    const u = new URL(String(value || '').trim());
    return u.protocol === 'https:' || u.protocol === 'http:' ? u.origin : null;
  } catch { return null; }
}

export async function serverOf(api) {
  let c = null;
  try { c = await api.config.get(); } catch { /* none */ }
  return originOf(c?.serverUrl);
}

/** Whether the server has a site of its own that a browser can open (https). A server named
 * by its address inside the stack (http) has none: no shared links, phone app or Immich site. */
export const hasSite = (origin) => /^https:/i.test(origin || '');

/** { origin, username } when connected to the admin's server, else null. */
export async function getConnection(api, server) {
  let list = [];
  try { list = await api.proxy.accounts(); } catch { return null; }
  let a = Array.isArray(list) ? list.find((x) => x.credentialId === CREDENTIAL) : null;
  // The server's address changed since the key was stored: drop it, and a new one is given.
  if (server && a?.connected && a.origin && originOf(a.origin) !== server) {
    try {
      await api.proxy.disconnect(CREDENTIAL);
      list = await api.proxy.accounts();
    } catch { return null; }
    a = Array.isArray(list) ? list.find((x) => x.credentialId === CREDENTIAL) : null;
  }
  if (!a?.connected || !a.origin) return null;
  if (server && originOf(a.origin) !== server) return null;
  return { origin: originOf(a.origin), username: a.username || '' };
}

async function post(api, url, body, extra = {}) {
  const init = { method: 'POST', responseType: 'text', ...extra };
  if (body !== undefined) { init.body = JSON.stringify(body); init.headers = { 'Content-Type': 'application/json' }; }
  return api.proxy.fetch(CREDENTIAL, url, init);
}

const parse = (b) => { if (typeof b !== 'string') return b; try { return JSON.parse(b); } catch { return null; } };
const wait = (ms, signal) => new Promise((resolve, reject) => {
  const t = setTimeout(resolve, ms);
  signal?.addEventListener('abort', () => { clearTimeout(t); reject(new ConnectError('cancelled')); }, { once: true });
});

/** The whole sign-in. onCode({ code, loginUrl }) once the page is open. Resolves true when connected. */
export async function connect(api, server, { onCode, signal, now = Date.now, sleep = wait } = {}) {
  const approved = await api.proxy.connect(CREDENTIAL, { mode: 'signin', ...(server ? { server } : {}) });
  const origin = originOf(approved?.origin);
  if (!origin) return false;
  if (server && origin !== server) { await forget(api); throw new ConnectError('wrong_server'); }
  try {
    const res = await post(api, `${origin}${FLOW_PATH}/flow`);
    if (!res || res.proxyError || res.status !== 200) throw new ConnectError(res?.status === 404 ? 'no_signin' : 'unreachable');
    const flow = parse(res.body);
    if (!flow?.poll_token || originOf(flow.login_url) !== origin || originOf(flow.poll_endpoint) !== origin) throw new ConnectError('bad_answer');
    onCode?.({ code: flow.code || '', loginUrl: flow.login_url });
    try { await api.ui.openExternalUrl(flow.login_url); } catch { /* reopen button */ }
    const started = now();
    for (;;) {
      if (signal?.aborted) throw new ConnectError('cancelled');
      const r = await post(api, flow.poll_endpoint, { token: flow.poll_token }, { capture: { secret: 'api_key', username: 'username' }, signal });
      if (r?.status === 200) {
        if (parse(r.body)?.captured) return true;
        throw new ConnectError('bad_answer');
      }
      if (r?.status === 403) throw new ConnectError('denied');
      if (r?.status === 410 || now() - started > POLL_TIMEOUT_MS) throw new ConnectError('expired');
      if (r?.proxyError === 'rate_limited' || r?.status === 404 || r?.status === 429) { await sleep(POLL_MS, signal); continue; }
      throw new ConnectError('unreachable');
    }
  } catch (err) {
    await forget(api);
    throw err;
  }
}

async function forget(api) {
  try {
    const conn = await getConnection(api, null);
    if (!conn) await api.proxy.disconnect(CREDENTIAL);
  } catch { /* nothing */ }
}

/** Deletes the key in Immich (connect service), then forgets it here. */
export async function disconnect(api) {
  const conn = await getConnection(api, null);
  if (conn) { try { await post(api, `${conn.origin}${FLOW_PATH}/revoke`); } catch { /* forget anyway */ } }
  await api.proxy.disconnect(CREDENTIAL);
}
