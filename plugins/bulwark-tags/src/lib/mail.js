// A mail carries a tag as a label of the mailbox's own (a JMAP keyword), so Mail shows it in its
// list and sidebar like any other. The label is made the first time it is used, named and
// coloured after the tag. Only the person's own mailbox is concerned.

// The colours on offer (those of konbi's illustrations), with the name Mail gives each.
export const COLORS = { '#f38ba8': 'red', '#fab387': 'orange', '#f9e2af': 'yellow', '#a6e3a1': 'green', '#94e2d5': 'teal', '#89b4fa': 'blue', '#cba6f7': 'purple', '#f5c2e7': 'pink', '#7f849c': 'gray' };
// Tags made with the colours offered before keep them.
const FORMER = { '#dc2626': 'red', '#ea580c': 'orange', '#ca8a04': 'yellow', '#16a34a': 'green', '#0d9488': 'teal', '#2563eb': 'blue', '#7c3aed': 'purple', '#64748b': 'gray' };

export const labelId = (tag) => `tag-${tag.id}`;
export const keywordOf = (tag) => `$label:${labelId(tag)}`;

const same = (a, b) => String(a).trim().toLowerCase() === String(b).trim().toLowerCase();
const colorOf = (tag) => COLORS[String(tag.color).toLowerCase()] || FORMER[String(tag.color).toLowerCase()] || 'gray';

/** Mail's labels, as far as they can be read. */
export const labelsOf = async (api) => { try { return (await api.keywords.list()) ?? []; } catch { return []; } };

/** The keywords that mean this tag on a mail: its own, and any label of Mail's with its name. */
export const keywordsFor = (labels, tag) => [...new Set([keywordOf(tag), ...labels.filter((l) => same(l.label, tag.name)).map((l) => `$label:${l.id}`)])];

/** Every tag is offered by Mail's own label menu too, under its name (a renamed tag follows). */
export async function offerInMail(api, tags) {
  try {
    const labels = await labelsOf(api);
    const missing = tags.filter((t) => !labels.some((l) => l.id === labelId(t) || same(l.label, t.name)));
    if (missing.length) await api.keywords.add(missing.map((t) => ({ id: labelId(t), label: t.name, color: colorOf(t) })));
    const renamed = tags.filter((t) => labels.some((l) => l.id === labelId(t) && l.label !== t.name));
    if (renamed.length) await api.keywords.update(renamed.map((t) => ({ id: labelId(t), label: t.name, color: colorOf(t) })));
  } catch { /* Mail's labels stay as they are; the tags still work from the panel */ }
}

export async function setOnMail(api, emailId, tag, on, accountId) {
  const labels = await labelsOf(api);
  const words = keywordsFor(labels, tag);
  if (!on) { for (const w of words) await api.email.removeKeyword(emailId, w, accountId); return; }
  // Mail's own label of that name where there is one, else one made after the tag.
  if (words.length > 1) return api.email.setKeyword(emailId, words[1], accountId);
  await api.keywords.add([{ id: labelId(tag), label: tag.name, color: colorOf(tag) }]);
  return api.email.setKeyword(emailId, keywordOf(tag), accountId);
}

export async function mailsOf(api, tag) {
  const words = keywordsFor(await labelsOf(api), tag);
  const found = await Promise.all(words.map((w) => api.email.search({ hasKeyword: w, limit: 50 })));
  const byId = new Map(found.flat().map((m) => [m.id, m]));
  return [...byId.values()].sort((a, b) => String(b.receivedAt ?? '').localeCompare(String(a.receivedAt ?? '')));
}
