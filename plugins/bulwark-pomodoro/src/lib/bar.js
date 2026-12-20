// What the webmail's bar shows (konbi, api.ui.setCountdown): the focus counting down, else the
// time spent on a task whose stopwatch runs. The bar counts by itself, even if this frame is
// slowed down.
export function bar(tracks, focus) {
  const ends = focus?.running ? [{ at: focus.endsAt, path: 'focus' }] : [];
  // `from`: the moment a stopwatch running without a stop would have started; the last started first.
  const since = tracks.filter((t) => t.since).sort((a, b) => b.since - a.since).map((t) => ({ from: t.since - t.total, path: '' }));
  return { ends, since };
}
