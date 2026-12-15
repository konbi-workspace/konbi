// The Admin service (sftpgo-hooks admin_service.py, port 8005) through Bulwark's proxy.
const CREDENTIAL = 'service';

export async function adminService(api) {
  let list = [];
  try { list = await api.proxy.accounts(); } catch { return null; }
  const a = Array.isArray(list) ? list.find((x) => x.credentialId === CREDENTIAL) : null;
  if (!a?.connected || !a.origin) return null;
  const base = String(a.origin).replace(/\/+$/, '');
  const call = async (method, path, body) => {
    const init = { method, responseType: 'text' };
    if (body !== undefined) { init.body = JSON.stringify(body); init.headers = { 'Content-Type': 'application/json' }; }
    const res = await api.proxy.fetch(CREDENTIAL, base + path, init);
    if (res?.proxyError) throw new Error(res.proxyError);
    let data = null;
    try { data = res?.body ? JSON.parse(res.body) : null; } catch { /* empty */ }
    if (!res || res.status >= 400) throw Object.assign(new Error(data?.error || `HTTP ${res?.status}`), { code: data?.error, status: res?.status });
    return data;
  };
  const one = (uid, rest = '') => `/admin/people/${encodeURIComponent(uid)}${rest}`;
  // The invitation is written in the administrator's webmail language.
  const lang = () => ({ lang: api.i18n.getLocale?.() || 'en' });
  return {
    whoami: () => call('GET', '/admin/whoami'),
    people: () => call('GET', '/admin/people'),
    invite: (f) => call('POST', '/admin/people', { ...f, ...lang() }),
    update: (uid, f) => call('PUT', one(uid), f),
    disable: (uid) => call('POST', one(uid, '/disable')),
    enable: (uid) => call('POST', one(uid, '/enable'), lang()),
    newLink: (uid) => call('POST', one(uid, '/invite'), lang()),
    retry: (uid) => call('POST', one(uid, '/retry'), lang()),
    remove: (uid, confirm) => call('DELETE', one(uid), { confirm }),
    groups: () => call('GET', '/admin/groups'),
    createGroup: (name) => call('POST', '/admin/groups', { name }),
    changeGroup: (id, f) => call('PUT', `/admin/groups/${id}`, f),
    deleteGroup: (id, confirm) => call('DELETE', `/admin/groups/${id}`, { confirm }),
    setMembers: (id, f) => call('PUT', `/admin/groups/${id}/members`, f),
    defaults: () => call('GET', '/admin/defaults'),
    setDefaults: (d) => call('PUT', '/admin/defaults', d),
    journal: () => call('GET', '/admin/journal'),
    secondFactors: () => call('GET', '/admin/second-factors'),
    resetSecondFactor: (uid) => call('POST', one(uid, '/second-factor/reset'), { confirm: uid }),
    // Home > Administration > Mail server (admin_mail.py)
    mail: () => call('GET', '/admin/mail'),
    mailQueue: () => call('GET', '/admin/mail/queue'),
    retryMail: (id) => call('POST', `/admin/mail/queue/${encodeURIComponent(id)}/retry`),
    cancelMail: (id) => call('DELETE', `/admin/mail/queue/${encodeURIComponent(id)}`),
    spam: () => call('GET', '/admin/mail/spam'),
    setSpam: (patch) => call('PUT', '/admin/mail/spam', patch),
    updateRules: () => call('POST', '/admin/mail/spam/update-rules'),
    security: () => call('GET', '/admin/mail/security'),
    setSecurity: (patch) => call('PUT', '/admin/mail/security', patch),
    block: (address, days) => call('POST', '/admin/mail/blocked', { address, ...(days ? { days } : {}) }),
    unblock: (id) => call('DELETE', `/admin/mail/blocked/${encodeURIComponent(id)}`),
    allow: (address) => call('POST', '/admin/mail/allowed', { address }),
    unallow: (id) => call('DELETE', `/admin/mail/allowed/${encodeURIComponent(id)}`),
    mailReports: () => call('GET', '/admin/mail/reports'),
    // Services: keys of outside services (admin_services.py)
    services: () => call('GET', '/admin/services'),
    setServiceKey: (name, value) => call('PUT', `/admin/services/${encodeURIComponent(name)}`, { value }),
    removeServiceKey: (name) => call('DELETE', `/admin/services/${encodeURIComponent(name)}`),
    // Home > Administration > File server (admin_files.py)
    connections: () => call('GET', '/admin/files/connections'),
    disconnect: (id) => call('DELETE', `/admin/files/connections/${encodeURIComponent(id)}`),
    space: () => call('GET', '/admin/files/space'),
    folders: () => call('GET', '/admin/files/folders'),
    testFolder: (name) => call('POST', `/admin/files/folders/${encodeURIComponent(name)}/test`),
    filesBlocked: () => call('GET', '/admin/files/blocked'),
    filesUnblock: (id) => call('DELETE', `/admin/files/blocked/${encodeURIComponent(id)}`),
  };
}

/** A readable message for an error of the service. */
export function errorText(t, e) {
  const k = `err.${e?.code}`; const v = t(k);
  return v && v !== k ? v : t('err.other', { message: e?.message || '?' });
}
