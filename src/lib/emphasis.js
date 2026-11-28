// Chatto's finer emphasis rule: `*` and `_` mark text only at the edges of words, so
// `snake_case`, `2*3*4` and faces such as ¯\_(ツ)_/¯ stay as typed. Ported from Chatto
// 0.6.0 (apps/frontend/src/lib/markdown.ts, AGPL-3.0).
const WORD_START = /^(?:\p{L}|\p{N}|\p{M})/u;
const WORD_END = /(?:\p{L}|\p{N}|\p{M})$/u;
const PARENTHESIZED_GLYPH = /^\([\p{L}\p{N}\p{S}]\p{M}*\)/u;
const STAR = 0x2a;
const UNDERSCORE = 0x5f;

/** A markdown-it inline rule: takes the marker runs that are not emphasis, as text. */
export function wordBoundaryEmphasis(state, silent) {
  const start = state.pos;
  const marker = state.src.charCodeAt(start);
  if (marker !== STAR && marker !== UNDERSCORE) return false;
  let runEnd = start + 1;
  while (runEnd < state.posMax && state.src.charCodeAt(runEnd) === marker) runEnd += 1;
  const single = runEnd - start === 1;
  const literal = (end) => {
    if (!silent) state.pending += state.src.slice(start, end);
    state.pos = end;
    return true;
  };

  // A one-glyph face in brackets, whatever script the glyph is from.
  if (single && state.src[runEnd] === '(') {
    const face = PARENTHESIZED_GLYPH.exec(state.src.slice(runEnd, state.posMax));
    const close = runEnd + (face?.[0].length ?? 0);
    if (face && close < state.posMax && state.src.charCodeAt(close) === marker && state.src.charCodeAt(close + 1) !== marker) return literal(close + 1);
  }

  // Two code units include a whole character beyond the basic plane.
  const wordAt = (i) => WORD_START.test(state.src.slice(i, i + 2));
  const before = WORD_END.test(state.src.slice(Math.max(0, start - 2), start));
  const after = wordAt(runEnd);
  // A single marker inside a word. (A double one may end bold right before a word.)
  if (single && before && after) return literal(runEnd);
  // Markers around punctuation only: no word on either side up to the next such marker.
  if (before || after) return false;
  for (let i = runEnd; i < state.posMax && state.src.charCodeAt(i) !== marker; i += 1) if (wordAt(i)) return false;
  for (let i = start - 1; i >= 0 && state.src.charCodeAt(i) !== marker; i -= 1) if (wordAt(i)) return false;
  return literal(runEnd);
}
