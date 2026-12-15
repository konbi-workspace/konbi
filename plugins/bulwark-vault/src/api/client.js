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

/** One file as a form upload. The file's name on the wire says nothing. */
function multipart(content) {
  const boundary = `konbi-${[...crypto.getRandomValues(new Uint8Array(16))].map((b) => b.toString(16).padStart(2, '0')).join('')}`;
  const encode = (text) => new TextEncoder().encode(text);
  const head = encode(`--${boundary}\r\nContent-Disposition: form-data; name="data"; filename="data"\r\nContent-Type: application/octet-stream\r\n\r\n`);
  const tail = encode(`\r\n--${boundary}--\r\n`);
  const body = new Uint8Array(head.length + content.length + tail.length);
  body.set(head);
  body.set(content, head.length);
  body.set(tail, head.length + content.length);
  return { body, type: `multipart/form-data; boundary=${boundary}` };
}

/** `authHeader` carries the session: vault-service turns it into `Authorization`. */
export function client(send, { authHeader = sessionHeader } = {}) {
  let token = null;

  async function call(method, path, { json, form, raw: bytes, type, auth = true, binary = false } = {}) {
    const headers = { accept: binary ? 'application/octet-stream' : 'application/json' };
    if (auth && token) headers[authHeader] = `Bearer ${token}`;
    let body;
    if (json !== undefined) {
      headers['content-type'] = 'application/json';
      body = JSON.stringify(json);
    } else if (form) {
      headers['content-type'] = 'application/x-www-form-urlencoded;charset=utf-8';
      body = new URLSearchParams(form).toString();
    } else if (bytes) {
      headers['content-type'] = type;
      body = bytes;
    }
    const answer = await send(method, path, { headers, body, binary });
    if (binary && answer.ok) return new Uint8Array(await answer.bytes());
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

    /** `second` is the second step when there is one: { provider, token, remember }. */
    signIn: (email, hash, device, second) => token_({
      grant_type: 'password', username: email, password: hash, scope: 'api offline_access', client_id: 'web',
      deviceType: '14', deviceIdentifier: device, deviceName: 'konbi Vault',
      ...(second ? { two_factor_provider: String(second.provider), two_factor_token: second.token, two_factor_remember: second.remember ? '1' : '0' } : {}),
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

    importAll: (body) => call('POST', '/api/ciphers/import', { json: body }),

    newAttachment: (id, body) => call('POST', `/api/ciphers/${encodeURIComponent(id)}/attachment/v2`, { json: body }),
    uploadAttachment(id, attachmentId, content) {
      const { body, type } = multipart(content);
      return call('POST', `/api/ciphers/${encodeURIComponent(id)}/attachment/${encodeURIComponent(attachmentId)}`, { raw: body, type });
    },
    /** The encrypted content: the server names a short-lived address, on its own host. */
    async downloadAttachment(id, attachmentId) {
      const found = await call('GET', `/api/ciphers/${encodeURIComponent(id)}/attachment/${encodeURIComponent(attachmentId)}`);
      const url = new URL(found.url, 'http://vault.invalid');
      return call('GET', url.pathname + url.search, { binary: true });
    },
    deleteAttachment: (id, attachmentId) => call('DELETE', `/api/ciphers/${encodeURIComponent(id)}/attachment/${encodeURIComponent(attachmentId)}`),

    publicKey: (userId) => call('GET', `/api/users/${encodeURIComponent(userId)}/public-key`),
    createOrganisation: (body) => call('POST', '/api/organizations', { json: body }),
    deleteOrganisation: (org, hash) => call('DELETE', `/api/organizations/${encodeURIComponent(org)}`, { json: { masterPasswordHash: hash } }),
    members: (org) => call('GET', `/api/organizations/${encodeURIComponent(org)}/users?includeCollections=true`),
    invite: (org, body) => call('POST', `/api/organizations/${encodeURIComponent(org)}/users/invite`, { json: body }),
    confirm: (org, member, key) => call('POST', `/api/organizations/${encodeURIComponent(org)}/users/${encodeURIComponent(member)}/confirm`, { json: { key } }),
    editMember: (org, member, body) => call('PUT', `/api/organizations/${encodeURIComponent(org)}/users/${encodeURIComponent(member)}`, { json: body }),
    removeMember: (org, member) => call('DELETE', `/api/organizations/${encodeURIComponent(org)}/users/${encodeURIComponent(member)}`),
    collectionDetails: (org) => call('GET', `/api/organizations/${encodeURIComponent(org)}/collections/details`),
    createCollection: (org, body) => call('POST', `/api/organizations/${encodeURIComponent(org)}/collections`, { json: body }),
    updateCollection: (org, id, body) => call('PUT', `/api/organizations/${encodeURIComponent(org)}/collections/${encodeURIComponent(id)}`, { json: body }),
    deleteCollection: (org, id) => call('DELETE', `/api/organizations/${encodeURIComponent(org)}/collections/${encodeURIComponent(id)}`),
    createSharedItem: (cipher, collectionIds) => call('POST', '/api/ciphers/create', { json: { cipher, collectionIds } }),
    shareItem: (id, body) => call('PUT', `/api/ciphers/${encodeURIComponent(id)}/share`, { json: body }),
    itemCollections: (id, body) => call('PUT', `/api/ciphers/${encodeURIComponent(id)}/collections_v2`, { json: body }),

    // The account itself. Each takes the master password's sign-in hash again.
    changeKdf: (body) => call('POST', '/api/accounts/kdf', { json: body }),
    emailToken: (body) => call('POST', '/api/accounts/email-token', { json: body }),
    changeEmail: (body) => call('POST', '/api/accounts/email', { json: body }),
    twoStep: () => call('GET', '/api/two-factor'),
    authenticator: (hash) => call('POST', '/api/two-factor/get-authenticator', { json: { masterPasswordHash: hash } }),
    enableAuthenticator: (body) => call('POST', '/api/two-factor/authenticator', { json: body }),
    disableAuthenticator: (body) => call('DELETE', '/api/two-factor/authenticator', { json: body }),
    recoveryCode: (hash) => call('POST', '/api/two-factor/get-recover', { json: { masterPasswordHash: hash } }),

    deleteAccount: (hash) => call('DELETE', '/api/accounts', { json: { masterPasswordHash: hash } }),

    createFolder: (body) => call('POST', '/api/folders', { json: body }),
    updateFolder: (id, body) => call('PUT', `/api/folders/${encodeURIComponent(id)}`, { json: body }),
    deleteFolder: (id) => call('DELETE', `/api/folders/${encodeURIComponent(id)}`),
  };
}
