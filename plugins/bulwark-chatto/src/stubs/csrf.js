// Stands in for @chatto/client's auth/csrf.js (scripts/build.mjs). That module reads the
// page's cookie for cookie sign-in, which this plugin never uses (the proxy adds a token,
// and the sandbox has no cookies). Bulwark rightly refuses plugins that read cookies.
export const CSRF_HEADER_NAME = 'X-CSRF-Token';
export const csrfToken = () => null;
export const csrfHeaders = () => ({});
export const withCSRFHeaders = (headers) => new Headers(headers);
export const csrfFetch = (input, init) => fetch(input, init);
