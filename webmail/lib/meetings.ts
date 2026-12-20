/**
 * konbi: TALK's meetings (Jitsi). MEET_URL is the meeting server, as
 * https://host[:port]. Setting it lets the webmail show its meetings in a frame
 * with the camera and microphone (proxy.ts, meeting-window.tsx). Unset, nothing
 * changes.
 */
export function meetOrigin(value: string | undefined = process.env.MEET_URL): string | null {
  if (!value) return null;
  try {
    const url = new URL(value);
    return url.protocol === 'https:' ? url.origin : null;
  } catch {
    return null;
  }
}

/** Whether an address is a meeting of that server's. */
export function isMeetingUrl(value: unknown, origin: string | null | undefined): value is string {
  if (typeof value !== 'string' || !origin) return false;
  try {
    return new URL(value).origin === origin;
  } catch {
    return false;
  }
}
