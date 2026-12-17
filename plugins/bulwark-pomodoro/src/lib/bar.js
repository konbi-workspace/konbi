// What the webmail's bar counts down (konbi, api.ui.setCountdown): every running countdown and
// the focus. The bar shows the next one to end, by itself, even if this frame is slowed down.
export function ends(timers, focus) {
  const list = timers.filter((t) => t.running).map((t) => ({ at: t.endsAt, path: '' }));
  if (focus?.running) list.push({ at: focus.endsAt, path: 'focus' });
  return list.sort((a, b) => a.at - b.at);
}
