// The keys of the News page, those of Mail where Mail has the action.
export const KEYS = [
  ['j / ↓', 'next'], ['k / ↑', 'previous'], ['Enter', 'open'], ['Esc', 'close'], ['Space', 'scroll'], ['v / o', 'site'],
  ['m', 'toggle'], ['Shift + A', 'all'], ['u', 'unread'], ['r', 'refresh'], ['?', 'help'],
];

/** The action a key press asks for, or null: never while typing, nor with Ctrl, Cmd or Alt. */
export function actionOf(event) {
  if (event.ctrlKey || event.metaKey || event.altKey || event.defaultPrevented) return null;
  const el = event.target;
  const tag = el?.tagName;
  if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT' || el?.isContentEditable) return null;
  const { key } = event;
  // A focused button or link keeps Enter and Space for itself.
  if ((key === 'Enter' || key === ' ') && (tag === 'BUTTON' || tag === 'A')) return null;
  if (key === 'A' && event.shiftKey) return 'all';
  if (key === '?') return 'help';
  return {
    j: 'next', ArrowDown: 'next', k: 'previous', ArrowUp: 'previous', Enter: 'open', Escape: 'close', ' ': 'scroll',
    v: 'site', o: 'site', m: 'toggle', u: 'unread', r: 'refresh',
  }[key] ?? null;
}
