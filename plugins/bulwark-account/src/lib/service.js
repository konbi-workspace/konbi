// The service's own-password route (sftpgo-hooks admin_service.py, port 8005) through Bulwark's proxy.
const CREDENTIAL = 'service';

export async function accountService(api) {
  let list = [];
  try { list = await api.proxy.accounts(); } catch { return null; }
  const a = Array.isArray(list) ? list.find((x) => x.credentialId === CREDENTIAL) : null;
  if (!a?.connected || !a.origin) return null;
  const base = String(a.origin).replace(/\/+$/, '');
  const call = async (path, body) => {
    const res = await api.proxy.fetch(CREDENTIAL, `${base}${path}`, {
      method: body ? 'POST' : 'GET', responseType: 'text',
      ...(body ? { headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) } : {}),
    });
    if (res?.proxyError) throw new Error(res.proxyError);
    let data = null;
    try { data = res?.body ? JSON.parse(res.body) : null; } catch { /* empty */ }
    if (!res || res.status >= 400) throw Object.assign(new Error(data?.error || `HTTP ${res?.status}`), { code: data?.error, status: res?.status });
    return data;
  };
  return {
    changePassword: (current, next) => call('/account/password', { current, new: next }),
    avatar: () => call('/account/avatar'),
    setAvatar: (avatar) => call('/account/avatar', { avatar }),
    avatars: () => call('/account/avatars'),
  };
}

export function errorText(t, e) {
  const k = `err.${e?.code}`; const v = t(k);
  return v && v !== k ? v : t('err.other', { message: e?.message || '?' });
}
