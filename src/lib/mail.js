// A mail carries a tag as a label of the mailbox's own (a JMAP keyword), so Mail shows it in its
// list and sidebar like any other. The label is made the first time it is used, named and
// coloured after the tag. Only the person's own mailbox is concerned.

export const COLORS = { '#dc2626': 'red', '#ea580c': 'orange', '#ca8a04': 'yellow', '#16a34a': 'green', '#0d9488': 'teal', '#2563eb': 'blue', '#7c3aed': 'purple', '#64748b': 'gray' };

export const labelId = (tag) => `tag-${tag.id}`;
export const keywordOf = (tag) => `$label:${labelId(tag)}`;

export async function setOnMail(api, emailId, tag, on, accountId) {
  if (!on) return api.email.removeKeyword(emailId, keywordOf(tag), accountId);
  await api.keywords.add([{ id: labelId(tag), label: tag.name, color: COLORS[String(tag.color).toLowerCase()] || 'gray' }]);
  return api.email.setKeyword(emailId, keywordOf(tag), accountId);
}

export const mailsOf = (api, tag) => api.email.search({ hasKeyword: keywordOf(tag), limit: 50 });
