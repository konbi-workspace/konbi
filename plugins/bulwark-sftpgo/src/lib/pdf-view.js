// What Drive's toolbar knows of the PDF reader (tested without React). The pages are drawn
// by the viewer frame (konbi infra stack/draw, src/pdf.js), which is told what to do and
// answers with {konbipdf: 1, type, …} messages; its file lists them.

export const PDF_START = { ready: false, page: 0, pages: 0, percent: 0, fit: null, found: null, failed: null };

const count = (n) => (Number.isInteger(n) && n > 0 ? n : 0);

/** The state after one of the viewer's messages; what it doesn't change stays. */
export function pdfState(state, m) {
  if (m.type === 'state') return { ...state, ready: true, page: count(m.page), pages: count(m.pages), percent: count(m.percent), fit: m.fit === 'page-width' || m.fit === 'page-fit' ? m.fit : null };
  if (m.type === 'found') return { ...state, found: { current: count(m.current), total: count(m.total), state: String(m.state) } };
  if (m.type === 'reply' && !m.ok) return { ...state, failed: m.password ? 'view.pdfPassword' : 'view.pdfFailed' };
  return state;
}

/** The page to go to for what was typed; null when it isn't a page number. */
export function typedPage(text, pages) {
  const s = String(text ?? '').trim();
  return /^\d{1,6}$/.test(s) && pages ? Math.min(pages, Math.max(1, Number(s))) : null;
}

/** The note beside the search box: '' until there is something to say. */
export function foundText(t, query, found) {
  if (!String(query).trim() || !found || found.state === 'pending') return '';
  return found.total ? t('view.pdfFound', { current: found.current, total: found.total }) : t('view.pdfNoMatch');
}

/** Where a link of the document leads: {web: address} or {mail: address}; null otherwise. The
 * address comes from the file, so only these two are followed. */
export function pdfLink(url) {
  let u;
  try { u = new URL(String(url)); } catch { return null; }
  if (u.protocol === 'http:' || u.protocol === 'https:') return { web: u.href };
  if (u.protocol !== 'mailto:') return null;
  let to = '';
  try { to = decodeURIComponent(u.pathname).trim(); } catch { return null; }
  return /^[^\s@<>,;]+@[^\s@<>,;]+$/.test(to) ? { mail: to } : null;
}
