// One's status in the webmail's account menu, the avatar at the foot of the app rail
// (api.ui.setAccountMenu): the presence choices, one's own line, and a way to change it.
// Drawn and kept up to date by the background instance.
import { effect } from '@chatto/client/reactivity';
import { PRESENCE, customStatus, presenceOf } from './status.js';
import { tr } from './i18n.js';

const NOTES = { 3: tr('No pop-ups'), 4: tr('Others see you offline') };
const cut = (text, most) => { const letters = [...text]; return letters.length > most ? `${letters.slice(0, most - 1).join('')}…` : text; };
// The webmail counts a label's length in UTF-16 units: half of them in code points is safe.
const LABEL = 60;

/** The menu for `chosen` ({ ready, status }) and a custom status (or null); null until
 * the presence choice is known. */
export function accountMenu(chosen, custom) {
  const now = chosen.ready ? presenceOf(chosen.status) : undefined;
  if (!now) return null;
  const line = custom ? cut(`${custom.emoji} ${custom.text}`.trim(), LABEL) : '';
  return {
    title: tr('Chat status'),
    presence: { dot: now.dot, label: [tr('Chat: ') + now.label, line].filter(Boolean).join(' · ') },
    items: [
      ...PRESENCE.map((p) => ({ id: `presence-${p.status}`, label: p.label, dot: p.dot, checked: p.status === now.status, ...(NOTES[p.status] ? { note: NOTES[p.status] } : {}) })),
      custom
        ? { id: 'status', label: cut(custom.text || custom.emoji, LABEL), note: tr('Change status…'), ...(custom.emoji ? { emoji: custom.emoji } : { icon: 'mood-smile' }) }
        : { id: 'status', label: tr('Set a status…'), icon: 'mood-smile' },
      ...(custom ? [{ id: 'clear', label: tr('Clear status'), icon: 'x' }] : []),
    ],
  };
}

/**
 *   presence    lib/status.js trackPresence
 *   read()      the signed-in user, as Chatto has them
 *   clear()     takes the custom status away
 *   show(menu)  hands the menu to the webmail; null takes it away
 *   edit()      opens the status dialog; resolves when it closes
 *   failed(text)
 */
export function createStatusMenu({ presence, read, clear, show, edit, failed, watch = effect }) {
  let user = null;
  let drawn = 'null';
  let stopped = false;
  const draw = () => {
    const { ready, status } = presence.preference;
    const menu = accountMenu({ ready, status }, customStatus(user));
    const key = JSON.stringify(menu);
    if (stopped || key === drawn) return;
    drawn = key;
    Promise.resolve(show(menu)).catch(() => { drawn = ''; });     // tried again at the next draw
  };
  const unwatch = watch(draw);                            // the choice, as it changes
  /** Reads one's own status again: it may have changed elsewhere, or ended. */
  const refresh = async () => { user = await read(); draw(); };
  const press = async (id) => {
    if (id === 'status') {
      await edit();
      await refresh().catch(() => {});
    } else if (id === 'clear') {
      try { await clear(); user = { ...user, customStatus: null }; draw(); } catch { failed(tr('Your status couldn’t be cleared.')); }
    } else if (id.startsWith('presence-')) {
      // A choice made elsewhere meanwhile wins: it is read again and shown.
      try { await presence.choose(Number(id.slice('presence-'.length))); } catch { failed(tr('Your status couldn’t be saved. Please choose again.')); }
    }
  };
  return {
    refresh,
    press,
    stop() {
      if (stopped) return;
      stopped = true;
      unwatch?.();
      if (drawn !== 'null') Promise.resolve(show(null)).catch(() => {});
    },
  };
}
