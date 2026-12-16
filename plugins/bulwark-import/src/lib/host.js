let hostApi = null;
export function setApi(api) { hostApi = api; }
export function getApi() {
  // eslint-disable-next-line no-undef
  if (!hostApi && typeof require === 'function') hostApi = require('@plugin-host');
  return hostApi;
}
