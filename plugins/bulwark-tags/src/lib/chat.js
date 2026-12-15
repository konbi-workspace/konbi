// A message carries a tag by naming it ("#name"). konbi's Chat service looks for them with the
// person's own sign-in (key "tags/chat"): only what they can read.

const CREDENTIAL = 'chat';

export async function chatsOf(api, tag) {
  const a = (await api.proxy.accounts()).find((x) => x.credentialId === CREDENTIAL && x.connected);
  if (!a?.origin) return [];
  const res = await api.proxy.fetch(CREDENTIAL, `${String(a.origin).replace(/\/+$/, '')}/tagged`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ tag: tag.name }), responseType: 'text' });
  if (!res || res.proxyError || res.status >= 300) return [];
  return JSON.parse(res.body || '{}').messages ?? [];
}
