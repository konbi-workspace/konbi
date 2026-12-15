// Message search (Chatto's feature record 033): what is asked, and the rows found.
import { MessageSearchOrder, MessageSearchState } from '@chatto/client/api/messageSearch';
import { oneLine } from './threads.js';
import { tr } from './i18n.js';

export const PAGE = 50;
export const ORDERS = [{ value: 'relevance', label: tr('Best match') }, { value: 'newest', label: tr('Newest') }];

/** What the server can do: 'ready', 'off', 'preparing' or 'unavailable'. */
export function availability(state) {
  if (state === MessageSearchState.READY || state === MessageSearchState.DEGRADED) return 'ready';
  if (state === MessageSearchState.DISABLED) return 'off';
  if (state === MessageSearchState.STARTING || state === MessageSearchState.INDEXING) return 'preparing';
  return 'unavailable';
}

/** Local midnight of a "YYYY-MM-DD", `days` later. */
function midnight(day, days = 0) {
  const [y, m, d] = day.split('-').map(Number);
  const date = new Date(y, m - 1, d + days);
  return Number.isNaN(date.getTime()) ? null : date;
}

/**
 * The request for what was typed and chosen: { request }, { problem } when it can't be
 * asked, or {} when there is nothing to look for. `until` includes its day.
 */
export function searchRequest({ text = '', roomId = '', authorId = '', since = '', until = '', files = false, order = 'relevance' } = {}, cursor = null) {
  const words = text.trim();
  if (words && !/[\p{L}\p{N}]/u.test(words)) return { problem: tr('Type some letters or numbers.') };
  if ((words.match(/"/g)?.length ?? 0) % 2) return { problem: tr('A quotation mark is still open.') };
  const from = since ? midnight(since) : null;
  const to = until ? midnight(until, 1) : null;
  if (from && to && from >= to) return { problem: tr('The first date is after the last.') };
  const query = [words, from ? `after:${from.toISOString()}` : '', to ? `before:${to.toISOString()}` : '', files ? 'has:attachment' : ''].filter(Boolean).join(' ');
  if (!query && !roomId && !authorId) return {};
  return { request: { query, ...(roomId ? { roomId } : {}), ...(authorId ? { authorId } : {}),
    order: order === 'newest' ? MessageSearchOrder.NEWEST : MessageSearchOrder.RELEVANCE, pageSize: PAGE, cursor } };
}

/** A result as a row. `name(roomId)`: what the menu calls the conversation. */
export function resultRow(result, name = () => null) {
  const known = name(result.roomId);
  const base = `r/${encodeURIComponent(result.roomId)}`;
  const thread = result.threadRootEventId ? `/t/${encodeURIComponent(result.threadRootEventId)}` : '';
  return {
    id: result.id, actorId: result.actorId, actor: result.actor,
    text: oneLine(result.body) || (result.attachmentCount === 1 ? tr('A file') : tr('{0} files', result.attachmentCount)),
    room: known ?? (result.roomName ? `#${result.roomName}` : tr('Direct message')),
    inThread: !!result.threadRootEventId, files: result.attachmentCount,
    at: result.createdAt ? new Date(result.createdAt) : null,
    path: `${base}${thread}/m/${encodeURIComponent(result.id)}`,
  };
}
