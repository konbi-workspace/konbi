// A memo carries a tag by naming it: "#name" in its text (Memos reads those itself). A tag of
// several words is written with dashes. The panel has its own Memos key ("tags/memos").

const CREDENTIAL = 'memos';

/** The ways a tag's name is written in a memo. */
export const hashtags = (tag) => {
  const name = tag.name.trim().replace(/\s+/g, '-');
  return [...new Set([name, name.toLowerCase()])];
};

export async function memosOf(api, tag) {
  const a = (await api.proxy.accounts()).find((x) => x.credentialId === CREDENTIAL && x.connected);
  if (!a?.origin) return [];
  const filter = `tag in [${hashtags(tag).map((n) => JSON.stringify(n)).join(', ')}]`;
  const res = await api.proxy.fetch(CREDENTIAL, `${String(a.origin).replace(/\/+$/, '')}/api/memos?pageSize=50&filter=${encodeURIComponent(filter)}`, { method: 'GET', responseType: 'text' });
  if (!res || res.proxyError || res.status >= 300) return [];
  return (JSON.parse(res.body || '{}').memos ?? []).map((m) => ({ name: m.name, text: String(m.content ?? '').split('\n')[0].slice(0, 120), tag: hashtags(tag).find((n) => m.tags?.includes(n)) ?? hashtags(tag)[0] }));
}
