// Personal settings (SPEC 8, M3): what is kept in this browser and what the account
// holds, as the screen uses it. No React.
import { tr } from './i18n.js';

export const SEND_MODES = [{ value: 'enter', label: tr('Enter') }, { value: 'modifier', label: tr('Ctrl + Enter (⌘ on a Mac)') }];

/** How one writes, kept in this browser: { send: 'enter' | 'modifier' }. */
export function composerPrefs(storage, viewerId) {
  const key = `composer:${viewerId}`;
  const listeners = new Set();
  let value = { send: 'enter' };
  let chosen = false;                                     // chosen here since the page opened
  const emit = () => listeners.forEach((l) => l());
  const ready = Promise.resolve(storage?.get(key)).then((kept) => {
    if (!chosen && SEND_MODES.some((m) => m.value === kept?.send)) { value = { send: kept.send }; emit(); }
  }).catch(() => {});
  return {
    ready,
    subscribe(listener) { listeners.add(listener); return () => listeners.delete(listener); },
    get: () => value,
    set(change) {
      chosen = true;
      value = { ...value, ...change };
      emit();
      return Promise.resolve(storage?.set(key, value));
    },
  };
}

/** Whether a key press in the message box sends the message. */
export function sends(event, mode, narrow) {
  if (event.key !== 'Enter' || event.shiftKey) return false;
  if (event.ctrlKey || event.metaKey) return true;
  // A phone's keyboard has no other way to start a line.
  return mode === 'enter' && !narrow;
}

// The account's time format (chatto.api.v1.TimeFormat).
export const TIME_FORMATS = [
  { value: '1', label: tr('As this device') },
  { value: '2', label: tr('12-hour (3:00 PM)') },
  { value: '3', label: tr('24-hour (15:00)') },
];
const CYCLES = { 2: 'h12', 3: 'h23' };

/** The account's settings as lib/timeline.js's `setTimePreference` takes them. */
export const timePreference = (settings) => ({ zone: settings?.timezone || undefined, cycle: CYCLES[settings?.timeFormat] });
