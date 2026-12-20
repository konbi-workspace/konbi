// konbi: the photo a person set in Settings, for the kit's Avatar, so that every app shows
// the same face as Mail. The frame asks the host once per address.
import * as React from 'react';

const RETRY_MS = 60_000;
let resolve: ((email: string) => Promise<unknown>) | null = null;
const kept = new Map<string, Promise<string | null>>();

export function setTeamPhotoResolver(fn: ((email: string) => Promise<unknown>) | null) { resolve = fn; kept.clear(); }

function photoOf(email: string): Promise<string | null> {
  const key = email.trim().toLowerCase();
  let found = kept.get(key);
  if (!found) {
    found = resolve!(key).then((v) => (typeof v === 'string' ? v : null), () => null);
    kept.set(key, found);
    // Without one yet: the plugin that gives them may still be starting.
    void found.then((v) => { if (v === null) setTimeout(() => kept.delete(key), RETRY_MS); });
  }
  return found;
}

export function useTeamPhoto(email?: string): string | null {
  const [photo, setPhoto] = React.useState<{ email: string; src: string } | null>(null);
  React.useEffect(() => {
    if (!resolve || !email?.includes('@')) return;
    let live = true;
    void photoOf(email).then((src) => { if (live && src) setPhoto({ email, src }); });
    return () => { live = false; };
  }, [email]);
  return photo && photo.email === email ? photo.src : null;
}
