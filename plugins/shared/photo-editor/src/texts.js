// Shared parts carry their texts, so no plugin repeats them in its manifest.

/** A function giving the host's `t` once these tables are registered with it. */
export function textsFor(locales) {
  const registered = new WeakSet();
  return (api) => {
    if (!registered.has(api.i18n)) {
      for (const [locale, strings] of Object.entries(locales)) api.i18n.addTranslations(locale, strings);
      registered.add(api.i18n);
    }
    return api.i18n.t;
  };
}
