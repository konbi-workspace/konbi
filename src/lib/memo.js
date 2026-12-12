// An article kept as a memo (the stack's Memos, through the webmail's plugin proxy, which
// adds the person's token from chat-service). Without that key there is no button.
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

/** Saved for the person alone, as a memo made from a message or an e-mail is. */
export async function publishMemo(api, article, url) {
  const base = await origin(api);
  if (!base) throw new Error('no-access');
  const res = await api.proxy.fetch(KEY, `${base}/api/memos`, {
    method: 'POST', headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ content: memoText(article, url), visibility: 'PRIVATE', state: 'NORMAL' }),
  });
  if (!res || res.proxyError || res.status >= 300) throw new Error('memos');
}
