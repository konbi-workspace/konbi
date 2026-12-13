// The colour of a konbi tag (Drive's list, key "tags": read only), for the #tag of a memo that
// bears its name, so that a tag looks the same in every app.

const KEY = 'tags';
export const hashKey = (name) => String(name).trim().split(/\s+/).join('-').toLowerCase();

export async function tagColors(api) {
  const account = (await api.proxy.accounts()).find((a) => a.credentialId === KEY && a.connected && a.origin);
  if (!account) return {};
  const res = await api.proxy.fetch(KEY, `${String(account.origin).replace(/\/+$/, '')}/drive/tags`, { method: 'GET', responseType: 'text' });
  if (!res || res.proxyError || res.status >= 300) return {};
  return Object.fromEntries((JSON.parse(res.body || '{}').tags ?? []).map((t) => [hashKey(t.name), t.color]));
}
