// What of the list is read, kept up to date here without asking the server again.

/** The addresses in the order shown, and those read (any telling of a story). */
export function order(data) {
  const stories = [...(data?.top ?? []), ...(data?.items ?? [])];
  const read = new Set(stories.flatMap((s) => [s, ...s.others]).filter((a) => a.read).map((a) => a.url));
  return { urls: stories.map((s) => s.url), read };
}

/** The article before or after the one read, going round: after the last comes the first. */
export function step(urls, current, by) {
  const at = urls.indexOf(current);
  return urls[at < 0 ? 0 : (at + by + urls.length) % urls.length];
}

/** The data with a story marked, found by any of its articles, the counts following. */
export function marked(data, url, read) {
  if (!data) return data;
  let changed = null;
  const story = (s) => {
    if (![s, ...s.others].some((a) => a.url === url)) return s;
    if (Boolean(s.read) !== read) changed = s.themes ?? [s.theme];
    return { ...s, read, others: s.others.map((a) => ({ ...a, read })) };
  };
  const top = data.top.map(story);
  const items = data.items.map(story);
  const by = read ? -1 : 1;
  const count = (n) => Math.max(0, n + by);
  return {
    ...data, top, items, total: changed && data.total !== undefined ? count(data.total) : data.total,
    tags: data.tags.map((x) => (changed?.includes(x.name) ? { ...x, count: count(x.count) } : x)),
  };
}
