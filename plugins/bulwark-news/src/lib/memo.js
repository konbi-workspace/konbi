// An article kept as a memo (the stack's Memos, through the webmail's plugin proxy, which
// adds the person's token from chat-service). Without that key there is no button. The
// article's first picture goes with it, as an attachment, when there is one to fetch.
const KEY = 'memos';
const MOST = 600;

async function origin(api) {
  const found = (await api.proxy.accounts()).find((a) => a.credentialId === KEY && a.connected);
  return String(found?.origin ?? '').replace(/\/+$/, '');
}
export const hasMemos = async (api) => { try { return !!(await origin(api)); } catch { return false; } };

/** The memo's text: the title, where it comes from, its first lines quoted, the address. */
export function memoText(article, url) {
  const start = (article.blocks ?? []).filter((b) => b.type === 'p' && b.runs).map((b) => b.runs.map((r) => r.t).join('').replace(/\s+/g, ' ').trim()).filter(Boolean);
  let quoted = '';
  for (const paragraph of start) {
    quoted += `${quoted ? '\n>\n' : ''}> ${paragraph.length > MOST ? `${paragraph.slice(0, MOST - 1)}…` : paragraph}`;
    if (quoted.length >= MOST / 2) break;
  }
  return [`**${String(article.title ?? '').trim() || url}**`, article.source, quoted, url, '#feed'].filter(Boolean).join('\n\n');
}

const toBase64 = (bytes) => {
  const all = new Uint8Array(bytes);
  let out = '';
  for (let i = 0; i < all.length; i += 0x8000) out += String.fromCharCode(...all.subarray(i, i + 0x8000));
  return btoa(out);
};

/** The key of the article's first picture (news-service's own copy), or null. */
export const firstPicture = (article) => (article.blocks ?? []).find((b) => b.type === 'img' && b.id)?.id ?? null;

/** Saved for the person alone, as a memo made from a message or an e-mail is. `picture(key)`
 *  gives a picture's bytes (or null); the memo is kept without one that can't be added. */
export async function publishMemo(api, article, url, picture = null) {
  const base = await origin(api);
  if (!base) throw new Error('no-access');
  const call = async (method, path, body) => {
    const res = await api.proxy.fetch(KEY, `${base}${path}`, { method, headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) });
    if (!res || res.proxyError || res.status >= 300) throw new Error('memos');
    return JSON.parse(res.body || '{}');
  };
  const memo = await call('POST', '/api/memos', { content: memoText(article, url), visibility: 'PRIVATE', state: 'NORMAL' });
  const key = picture && firstPicture(article);
  if (!key || !memo.name) return;
  try {
    const bytes = await picture(key);
    if (bytes?.byteLength) await call('POST', '/api/attachments', { filename: 'image.jpg', type: 'image/jpeg', content: toBase64(bytes), memo: memo.name });
  } catch { /* the text alone is still worth keeping */ }
}
