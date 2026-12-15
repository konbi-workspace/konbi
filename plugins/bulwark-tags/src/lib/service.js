// The tags are kept by konbi's Drive service, the same ones as Drive's (infra stack/sftpgo-hooks/
// tags.py). This app has its own key for it ("tags/service"), which opens these calls only.

const CREDENTIAL = 'service';

/** The service, or null where there is none for this person. */
export async function tagService(api) {
  let list = [];
  try { list = await api.proxy.accounts(); } catch { return null; }
  const a = Array.isArray(list) ? list.find((x) => x.credentialId === CREDENTIAL) : null;
  if (!a?.connected || !a.origin) return null;
  const base = String(a.origin).replace(/\/+$/, '');
  const call = async (method, path, body) => {
    const res = await api.proxy.fetch(CREDENTIAL, base + path, {
      method, headers: { 'Content-Type': 'application/json' }, body: body === undefined ? undefined : JSON.stringify(body), responseType: 'text',
    });
    if (!res || res.proxyError) throw new Error(res?.proxyError || 'no answer');
    let answer = {};
    try { answer = JSON.parse(res.body); } catch { /* not the service's answer */ }
    if (res.status >= 400) throw new Error(String(answer.error || `HTTP ${res.status}`));
    return answer;
  };
  return {
    list: () => call('GET', '/drive/tags'),                    // {tags: [{id, name, color, group, count}], groups}
    items: (id) => call('GET', `/drive/tags/items?tag=${encodeURIComponent(id)}`),
    create: (name, color) => call('POST', '/drive/tags', { name, color }),
    change: (id, patch) => call('POST', `/drive/tags/${id}`, patch),       // {name?, color?}
    remove: (id) => call('DELETE', `/drive/tags/${id}`),                   // the tag, never what carries it
  };
}
