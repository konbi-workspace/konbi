// The server the plugin is built for (SPEC 14: server, library and plugin move together).
export const SERVER_RELEASE = '0.6';

/** True when the server's version is known and isn't the release this plugin is built for. */
export function otherRelease(version) {
  const found = /^v?(\d+\.\d+)\./.exec(String(version ?? ''));
  return found ? found[1] !== SERVER_RELEASE : false;
}
