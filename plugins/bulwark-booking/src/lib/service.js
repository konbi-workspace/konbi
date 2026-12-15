// booking-service, through the webmail's proxy (the person's key stays on the server).
const SERVICE = 'service';

export const zoneOf = (api) => api.user?.getTimeZone?.() ?? Intl.DateTimeFormat().resolvedOptions().timeZone;

/** Every request says the person's zone and language: their public pages and mails follow. */
export async function ask(api, op, more = {}) {
  const origin = (await api.proxy.accounts()).find((a) => a.credentialId === SERVICE && a.connected)?.origin;
  if (!origin) throw new Error('no-access');
  const res = await api.proxy.fetch(SERVICE, `${origin}/api`, {
    method: 'POST', headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ op, zone: await zoneOf(api), lang: String(api.i18n.locale || 'en').slice(0, 2), ...more }),
  });
  if (!res || res.proxyError || res.status !== 200) throw Object.assign(new Error(res?.proxyError || `booking: HTTP ${res?.status}`), { status: res?.status });
  return JSON.parse(res.body);
}
