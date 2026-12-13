// Pomodoro for Bulwark (konbi): a focus timer inside Calendar. See README.md.
import { getApi, setApi } from './lib/host.js';
import { KEY, read, tick } from './lib/timer.js';
import { PomodoroPage } from './ui/timer.js';

export async function activate(api) {
  setApi(api);
  const t = getApi().i18n.t;
  await api.ui.setPages([{ id: 'pomodoro', title: t('page.title'), icon: 'clock', keepAlive: true, calendar: true }]);
  // This frame alone ends the phases, whatever is on screen.
  setInterval(() => void watch(getApi()), 1000);
}

export async function watch(api, now = Date.now()) {
  const kept = await api.storage.get(KEY);
  if (!kept) return;
  const { state, ended } = tick(read(kept, now), now);
  if (!ended) return;
  await api.storage.set(KEY, state);
  const t = api.i18n.t;
  const notification = { title: t(ended === 'focus' ? 'done.focus' : 'done.break'), body: t(ended === 'focus' ? 'done.takeBreak' : 'done.backToWork'), tag: 'pomodoro' };
  try { await api.notifications.show(notification); } catch { api.toast.info(notification.title); }
}

export const slots = {
  'app-page': { component: PomodoroPage },
};
