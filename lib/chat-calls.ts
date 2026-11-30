/**
 * konbi: voice and video calls for Chat (bulwark-chatto SPEC 10, change K2).
 *
 * CHAT_CALLS_URL is the LiveKit server that calls connect to, as wss://host[:port].
 * Setting it lets the webmail's own pages, never a plugin frame, reach that server and
 * use the camera and microphone (proxy.ts). Unset, nothing changes.
 */
export function chatCallsUrl(value: string | undefined = process.env.CHAT_CALLS_URL): string | null {
  if (!value) return null;
  try {
    const url = new URL(value);
    return url.protocol === 'wss:' ? `wss://${url.host}` : null;
  } catch {
    return null;
  }
}

/** What connect-src needs for it: the signalling socket, and the checks LiveKit's client
 * makes over https when that socket fails. */
export function chatCallsConnectSources(url: string): string[] {
  return [url, url.replace(/^wss:/, 'https:')];
}
