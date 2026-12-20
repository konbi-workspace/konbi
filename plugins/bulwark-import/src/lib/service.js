// import-service, through Bulwark's plugin proxy.
const CREDENTIAL = 'service';

export const localeOf = (api) => String(api.i18n?.getLocale?.() ?? api.i18n?.locale ?? 'en');

export async function importService(api) {
  let list = [];
  try { list = await api.proxy.accounts(); } catch { return null; }
  const a = Array.isArray(list) ? list.find((x) => x.credentialId === CREDENTIAL) : null;
  if (!a?.connected || !a.origin) return null;
  const base = String(a.origin).replace(/\/+$/, '');
  const call = async (method, path, body) => {
    const res = await api.proxy.fetch(CREDENTIAL, `${base}${path}`, {
      method, responseType: 'text',
      ...(body ? { headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) } : {}),
    });
    if (res?.proxyError) throw new Error(res.proxyError);
    let data = null;
    try { data = res?.body ? JSON.parse(res.body) : null; } catch { /* empty */ }
    if (!res || res.status >= 400) throw Object.assign(new Error(data?.error || `HTTP ${res?.status}`), { code: data?.error, status: res?.status });
    return data;
  };
  return {
    get: async () => (await call('GET', `/import?lang=${encodeURIComponent(localeOf(api))}`)).import,
    check: (address, password) => call('POST', '/check', { address, password }),
    start: async (address, password) => (await call('POST', '/import', { address, password })).import,
    resume: async (password) => (await call('POST', '/import/password', { password })).import,
    cancel: async () => (await call('DELETE', '/import')).import,
  };
}

export function errorText(t, e) {
  const k = `err.${e?.code}`; const v = e?.code ? t(k) : k;
  return v && v !== k ? v : t('err.other');
}
