// Home > Administration > Mail server: the plain parts (admin_mail.py in the stack answers).

/** The spam filter's strictness: the score from which a message goes to Junk. */
export const STRICTNESS = [
  { id: 'lenient', score: 8 },
  { id: 'balanced', score: 5 },
  { id: 'strict', score: 3 },
];
export const strictnessOf = (score) => STRICTNESS.find((s) => s.score === Number(score))?.id ?? 'custom';
/** "Refuse the most suspicious": refused from this score on, when on. */
export const REJECT_SCORE = 15;

/** Failures a day before an address is banned (0: never), and how long a ban lasts (0: for ever). */
export const BAN_COUNTS = [0, 10, 30, 100, 300];
export const BAN_DAYS = [1, 7, 30, 0];

/** A certificate that ends within three weeks deserves a word. */
export const soon = (iso, now = Date.now()) => !!iso && Date.parse(iso) - now < 21 * 86400000;

export function when(locale, iso, withTime = false) {
  if (!iso) return '';
  try {
    return new Intl.DateTimeFormat(locale || 'en', withTime ? { dateStyle: 'medium', timeStyle: 'short' } : { dateStyle: 'medium' }).format(new Date(iso));
  } catch { return String(iso).slice(0, withTime ? 16 : 10); }
}

/** The locale key of a recipient's status in the queue (Stalwart's @type, any case). */
export function statusKey(status) {
  const s = String(status || '').toLowerCase();
  if (s.includes('temporary')) return 'mail.queue.temporary';
  if (s.includes('permanent')) return 'mail.queue.permanent';
  if (s.includes('completed') || s.includes('delivered')) return 'mail.queue.delivered';
  return 'mail.queue.scheduled';
}

/** A report's line: who sent it and what it says, for the list. */
export function reportVerdict(r) {
  if (!r.messages) return 'none';
  return r.failed ? 'failed' : 'ok';
}
