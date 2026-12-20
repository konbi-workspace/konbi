// Settings, kept in the plugin's storage: the page and the Settings section are separate
// frames that share only that.
import { cleanSettings } from '../model/settings.js';

const KEY = 'vault.settings';

export async function loadSettings(api) {
  try { return cleanSettings(await api.storage?.get(KEY)); } catch { return cleanSettings(null); }
}

export async function saveSettings(api, settings) {
  const clean = cleanSettings(settings);
  await api.storage.set(KEY, clean);
  return clean;
}
