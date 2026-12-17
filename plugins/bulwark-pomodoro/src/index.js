// Time for Bulwark (konbi): countdowns, a stopwatch and focus (the Pomodoro method). The plugin
// keeps its id, "pomodoro", so what people had is still there. See README.md.
import { ends } from './lib/bar.js';
import { getApi, setApi } from './lib/host.js';
import { KEY, read, tick } from './lib/timer.js';
import * as countdowns from './lib/timers.js';
import { PAGE_ID, TimePage } from './ui/page.js';

export async function activate(api) {
  setApi(api);
  const t = getApi().i18n.t;
  await api.ui.setPages([{ id: PAGE_ID, title: t('page.title'), icon: 'clock', keepAlive: true, homeOnly: true }]);
  // This frame alone ends the countdowns, whatever is on screen.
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
  const { timers, ended } = countdowns.tick(countdowns.read(await api.storage.get(countdowns.KEY)), now);
  if (ended.length) await api.storage.set(countdowns.KEY, timers);
  for (const timer of ended) {
    const name = timer.name || t('timer.unnamed', { count: timer.minutes });
    await notify(api, { title: t('done.timer', { name }), body: t('done.elapsed', { count: timer.minutes }), tag: `timer:${timer.id}` });
  }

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
  await tellBar(api, ends(timers, focus));
}

async function notify(api, notification) {
  try { await api.notifications.show(notification); } catch { api.toast.info(notification.title); }
}

async function tellBar(api, list) {
  const next = JSON.stringify(list);
  if (next === told) return;
  told = next;
  try { await api.ui.setCountdown(list.length ? { page: PAGE_ID, ends: list } : null); } catch { /* a webmail from before konbi113 */ }
}

export const slots = {
  'app-page': { component: TimePage },
};
