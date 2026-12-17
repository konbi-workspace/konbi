// Time for Bulwark (konbi): time on tasks, a stopwatch and focus (the Pomodoro method). The plugin
// keeps its id, "pomodoro", so what people had is still there. See README.md.
import { bar } from './lib/bar.js';
import { getApi, setApi } from './lib/host.js';
import { KEY, read, tick } from './lib/timer.js';
import * as tracks from './lib/tracks.js';
import { PAGE_ID, TimePage } from './ui/page.js';

export async function activate(api) {
  setApi(api);
  const t = getApi().i18n.t;
  await api.ui.setPages([{ id: PAGE_ID, title: t('page.title'), icon: 'clock', keepAlive: true, homeOnly: true }]);
  // This frame alone ends the focus, whatever is on screen.
  let busy = false;
  setInterval(() => {
    if (busy) return;
    busy = true;
    void watch(getApi()).finally(() => { busy = false; });
  }, 1000);
}

let told = null;                                              // what the bar was last told
export const forget = () => { told = null; };

export async function watch(api, now = Date.now()) {
  const t = api.i18n.t;
  let focus = null;
  const kept = await api.storage.get(KEY);
  if (kept) {
    const after = tick(read(kept, now), now);
    focus = after.state;
    if (after.ended) {
      await api.storage.set(KEY, after.state);
      const done = after.ended === 'focus';
      await notify(api, { title: t(done ? 'done.focus' : 'done.break'), body: t(done ? 'done.takeBreak' : 'done.backToWork'), tag: 'pomodoro' });
    }
  }
  await tellBar(api, bar(tracks.read(await api.storage.get(tracks.KEY)), focus));
}

async function notify(api, notification) {
  try { await api.notifications.show(notification); } catch { api.toast.info(notification.title); }
}

async function tellBar(api, shown) {
  const next = JSON.stringify(shown);
  if (next === told) return;
  told = next;
  try { await api.ui.setCountdown(shown.ends.length || shown.since.length ? { page: PAGE_ID, ...shown } : null); } catch { /* a webmail from before konbi113 */ }
}

export const slots = {
  'app-page': { component: TimePage },
};
