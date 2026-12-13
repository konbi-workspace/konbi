// Pomodoro for Bulwark (konbi): a focus timer inside Calendar and beside every app. See README.md.
import { getApi, setApi } from './lib/host.js';
import { KEY, read, tick } from './lib/timer.js';
import { PomodoroPage, PomodoroPanel } from './ui/timer.js';

export async function activate(api) {
  setApi(api);
  const t = getApi().i18n.t;
  await api.ui.setPages([{ id: 'pomodoro', title: t('page.title'), icon: 'clock', keepAlive: true, calendar: true }]);
  await api.ui.setSidePanel({ title: t('page.title'), icon: 'clock' });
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
  'side-panel': { component: PomodoroPanel, fill: true },      // beside Mail and the apps' pages
  'app-side-panel': { component: PomodoroPanel },              // beside Calendar, Contacts, Files, Settings
};
