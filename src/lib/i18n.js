// The app in the webmail's language: English as written in the code, French and German from
// the tables. The webmail says its language before the plugin's code runs.
import fr from './i18n/fr.js';
import de from './i18n/de.js';

const TABLES = { fr, de };

/** The webmail's locale, or undefined to leave dates to the device. */
export const appLocale = () => globalThis.__PLUGIN_LOCALE__ || undefined;

/** `text` in the webmail's language, its {0}, {1}… replaced by `values`. */
export function tr(text, ...values) {
  const found = TABLES[(appLocale() ?? 'en').slice(0, 2)]?.[text] ?? text;
  return values.length ? found.replace(/\{(\d)\}/g, (all, i) => (i < values.length ? String(values[i]) : all)) : found;
}
