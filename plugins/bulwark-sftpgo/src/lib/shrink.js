// "Reduce size" for a PDF (SPEC F22): konbi's service does it (Ghostscript, on the server)
// and saves a copy beside the file. Asked with the same credential as shared folders.

export const SHRINK_LEVELS = ['light', 'medium', 'strong'];
export const POLL_MS = 1500;

export const isPdf = (entry) => !!entry && !entry.isDir && /\.pdf$/i.test(entry.name || '');

/** The text for the service's reason. */
export function shrinkError(reason) {
  const known = {
    damaged: 'damaged', timeout: 'timeout', 'too large': 'tooLarge', quota: 'quota',
    'one at a time': 'busy', busy: 'busy', forbidden: 'forbidden', unavailable: 'unavailable',
  };
  return `pdf.error.${known[reason] || 'failed'}`;
}

/**
 * Ask for a smaller copy and wait for it: resolves to {result?, before, after} (no result:
 * it wouldn't have been smaller). Rejects with an Error whose `reason` is the service's.
 * `live()` false stops waiting (the server goes on) and resolves to null.
 */
export async function shrinkPdf(service, { path, level, word }, { live = () => true, sleep = (ms) => new Promise((r) => setTimeout(r, ms)) } = {}) {
  const fail = (reason) => Object.assign(new Error(reason), { reason });
  if (!service) throw fail('unavailable');
  const asked = await service.shrink(path, level, word);
  if (!asked.job) throw fail(asked.error === 'not found' ? 'unavailable' : asked.error);
  let missed = 0;
  for (;;) {
    await sleep(POLL_MS);
    if (!live()) return null;
    let state;
    try { state = await service.shrinkState(asked.job); missed = 0; } catch (err) { if (++missed < 5) continue; throw err; }
    if (state.state === 'done') return { result: state.result, before: state.before, after: state.after };
    if (state.state === 'failed') throw fail(state.error);
  }
}
