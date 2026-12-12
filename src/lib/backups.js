// backup-service through Bulwark's proxy. The recovery key and downloaded files are handed to
// the browser's downloads, never kept by the plugin.
export const CREDENTIAL = 'service';

export class BackupError extends Error {
  constructor(status, code) {
    super(code);
    this.status = status;
    this.code = code;
  }
}

/** `scope` is "mine" (one's own data) or "server" (the whole server, administrators only). */
export function backupsClient(api, scope = 'mine') {
  let origin = null;
  const scoped = (path) => (scope === 'server' ? `${path}${path.includes('?') ? '&' : '?'}scope=server` : path);

  async function call(method, path, body, binary = false) {
    if (!origin) {
      const list = await api.proxy.accounts();
      const found = (Array.isArray(list) ? list : []).find((a) => a.credentialId === CREDENTIAL);
      if (!found?.connected || !found.origin) throw new BackupError(403, 'unavailable');
      origin = String(found.origin).replace(/\/+$/, '');
    }
    const init = { method, headers: { accept: binary ? 'application/octet-stream' : 'application/json' }, responseType: binary ? 'arraybuffer' : 'text' };
    if (body !== undefined) {
      init.headers['content-type'] = 'application/json';
      init.body = JSON.stringify(body);
    }
    const res = await api.proxy.fetch(CREDENTIAL, origin + scoped(path), init);
    if (!res || res.proxyError) throw new BackupError(0, res?.proxyError ?? 'unreachable');
    const ok = res.status >= 200 && res.status < 300;
    if (ok && binary) return res.body;
    let data = null;
    try { data = JSON.parse(typeof res.body === 'string' ? res.body : new TextDecoder().decode(res.body)); } catch { data = null; }
    if (!ok || !data) throw new BackupError(res.status, data?.error ?? 'unreachable');
    return data;
  }

  const at = (id, what, path) => `/snapshots/${encodeURIComponent(id)}/${what}?path=${encodeURIComponent(path)}`;
  return {
    // The language goes along: that of the mail sent after each backup.
    overview: () => call('GET', `/me?lang=${encodeURIComponent(api.i18n?.getLocale?.() ?? api.i18n?.locale ?? 'en')}`),
    run: () => call('POST', '/run', {}),
    sshKey: async () => (await call('GET', '/ssh-key')).key,
    hostKey: (host, port) => call('POST', '/host-key', { host, port }),
    destination: (value) => call('PUT', '/destination', value),
    schedule: (value) => call('PUT', '/schedule', value),
    recoveryKey: async () => (await call('POST', '/recovery-key', {})).key,
    files: (id, path) => call('GET', at(id, 'files', path)),
    file: (id, path) => call('GET', at(id, 'file', path), undefined, true),
  };
}
