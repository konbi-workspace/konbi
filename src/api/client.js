// Vaultwarden's routes this plugin uses. `send(method, path, {headers, body})` does the
// request: through Bulwark's proxy and vault-service in the plugin, directly in the
// interoperability check. Nothing here sees a key or a password.

export class ApiError extends Error {
  constructor(status, message, data) {
    super(message);
    this.name = 'ApiError';
    this.status = status;
    this.data = data;
  }
}

const sessionHeader = 'x-vault-token';

/** `authHeader` carries the session: vault-service turns it into `Authorization`. */
export function client(send, { authHeader = sessionHeader } = {}) {
  let token = null;

  async function call(method, path, { json, form, auth = true } = {}) {
    const headers = { accept: 'application/json' };
    if (auth && token) headers[authHeader] = `Bearer ${token}`;
    let body;
    if (json !== undefined) {
      headers['content-type'] = 'application/json';
      body = JSON.stringify(json);
    } else if (form) {
      headers['content-type'] = 'application/x-www-form-urlencoded;charset=utf-8';
      body = new URLSearchParams(form).toString();
    }
    const answer = await send(method, path, { headers, body });
    const raw = await answer.text();
    let data = null;
    try { data = raw ? JSON.parse(raw) : null; } catch { data = null; }
    if (!answer.ok) {
      throw new ApiError(answer.status, data?.errorModel?.message ?? data?.message ?? data?.error ?? `${answer.status}`, data);
    }
    return data;
  }

  async function token_(form) {
    const data = await call('POST', '/identity/connect/token', { form, auth: false });
    token = data.access_token;
    return data;
  }

  return {
    prelogin: (email) => call('POST', '/identity/accounts/prelogin', { json: { email }, auth: false }),

    signIn: (email, hash, device) => token_({
      grant_type: 'password', username: email, password: hash, scope: 'api offline_access', client_id: 'web',
      deviceType: '14', deviceIdentifier: device, deviceName: 'konbi Vault',
    }),
    refresh: (refreshToken) => token_({ grant_type: 'refresh_token', refresh_token: refreshToken, client_id: 'web' }),
    forget() { token = null; },

    sync: () => call('GET', '/api/sync?excludeDomains=true'),
    revision: () => call('GET', '/api/accounts/revision-date'),

    createItem: (body) => call('POST', '/api/ciphers', { json: body }),
    updateItem: (id, body) => call('PUT', `/api/ciphers/${encodeURIComponent(id)}`, { json: body }),
    trashItem: (id) => call('PUT', `/api/ciphers/${encodeURIComponent(id)}/delete`),
    restoreItem: (id) => call('PUT', `/api/ciphers/${encodeURIComponent(id)}/restore`),
    deleteItem: (id) => call('DELETE', `/api/ciphers/${encodeURIComponent(id)}`),

    createFolder: (body) => call('POST', '/api/folders', { json: body }),
    updateFolder: (id, body) => call('PUT', `/api/folders/${encodeURIComponent(id)}`, { json: body }),
    deleteFolder: (id) => call('DELETE', `/api/folders/${encodeURIComponent(id)}`),
  };
}
