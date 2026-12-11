// The way to Chat's settings, which are a page of the webmail's Settings (Add-ons → Chat).
// The webmail opens the page and nothing more, so the place asked for is left in the
// plugin's storage for the page to take.

import { settingsPath } from './route.js';
import { tr } from './i18n.js';

const KEY = 'settings:open';
const FIRST = settingsPath();
const FRESH = 30_000;                                     // older: a visit of its own

/** `path`: a settings address of lib/route.js. False when the webmail can't go there. */
export async function openSettings(api, path = FIRST, now = Date.now()) {
  await Promise.resolve(api.storage?.set(KEY, { path, at: now })).catch(() => {});
  const went = api.ui.openSettings ? await api.ui.openSettings().catch(() => false) : false;
  if (!went) api.toast.info(tr('Chat’s settings are in Settings, under Add-ons.'));
  return went;
}

/** The place asked for just now, once; else the first page. */
export async function takeSettingsPath(storage, now = Date.now()) {
  const kept = await Promise.resolve(storage?.get(KEY)).catch(() => null);
  if (!kept) return FIRST;
  await Promise.resolve(storage.remove?.(KEY)).catch(() => {});
  return typeof kept.path === 'string' && now - kept.at < FRESH ? kept.path : FIRST;
}
