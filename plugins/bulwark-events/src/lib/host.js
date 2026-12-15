// The api object inside a slot iframe. Background code gets it through
// activate(api); slot components ask the runtime for it here. Tests set it.
// Adapted from Bulwark's Nextcloud plugin (AGPL-3.0).
//
// i18n.t gains plurals: with { count: 1 } it tries "<key>_one" first.

let hostApi = null;

export function withPlurals(api) {
  if (!api?.i18n?.t || api.i18n.t.konbiPlurals) return api;
  const base = api.i18n.t.bind(api.i18n);
  const t = (key, vars) => {
    if (vars && Number(vars.count) === 1) {
      const one = base(`${key}_one`, vars);
      if (one && one !== `${key}_one`) return one;
    }
    return base(key, vars);
  };
  t.konbiPlurals = true;
  try { api.i18n.t = t; } catch { /* frozen: leave as is */ }
  return api;
}

export function getApi() {
  if (!hostApi && typeof require === 'function') {
    // eslint-disable-next-line no-undef
    hostApi = withPlurals(require('@plugin-host'));
  }
  return hostApi;
}

export function setApi(api) {
  hostApi = withPlurals(api);
}
