// vpn-service through Bulwark's proxy. A device's configuration holds its private key: it is
// shown or downloaded, never stored by the plugin.
export const CREDENTIAL = 'service';

export class VpnError extends Error {
  constructor(status, code) {
    super(code);
    this.status = status;
    this.code = code;
  }
}

export function vpnClient(api) {
  let origin = null;

  async function call(method, path, body) {
    if (!origin) {
      const list = await api.proxy.accounts();
      const found = (Array.isArray(list) ? list : []).find((a) => a.credentialId === CREDENTIAL);
      if (!found?.connected || !found.origin) throw new VpnError(403, 'unavailable');
      origin = String(found.origin).replace(/\/+$/, '');
    }
    const init = { method, headers: { accept: 'application/json' }, responseType: 'text' };
    if (body !== undefined) {
      init.headers['content-type'] = 'application/json';
      init.body = JSON.stringify(body);
    }
    const res = await api.proxy.fetch(CREDENTIAL, origin + path, init);
    if (!res || res.proxyError) throw new VpnError(0, res?.proxyError ?? 'unreachable');
    let data = null;
    try { data = JSON.parse(typeof res.body === 'string' ? res.body : new TextDecoder().decode(res.body)); } catch { data = null; }
    if (res.status < 200 || res.status >= 300 || !data) throw new VpnError(res.status, data?.error ?? 'unreachable');
    return data;
  }

  const one = (id) => `/devices/${encodeURIComponent(id)}`;
  return {
    mine: () => call('GET', '/me'),
    everyone: async () => (await call('GET', '/all')).devices,
    add: (name) => call('POST', '/devices', { name }),
    setup: (id) => call('GET', one(id)),
    remove: (id) => call('DELETE', one(id)),
    adblock: (on) => call('PUT', '/adblock', { on }),
    allow: (domain) => call('POST', '/allowed', { domain }),
    disallow: (domain) => call('DELETE', `/allowed/${encodeURIComponent(domain)}`),
  };
}
