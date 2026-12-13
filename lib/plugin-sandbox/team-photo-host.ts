// konbi: the photo behind an address, as the plugin that holds the team's photos gives it
// (the account plugin's onAvatarResolve). Only pictures held in the address itself: no
// outside address reaches a plugin this way.
import { avatarHooks } from '../plugin-hooks';

export async function teamPhoto(email: unknown): Promise<string | null> {
  if (typeof email !== 'string' || !email.includes('@') || email.length > 254) return null;
  if (avatarHooks.onAvatarResolve.size === 0) return null;
  const url = await avatarHooks.onAvatarResolve.transform(null as string | null, { email, name: '' });
  return typeof url === 'string' && url.startsWith('data:image/') ? url : null;
}
