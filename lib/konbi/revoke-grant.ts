import type { cookies } from 'next/headers';
import { logger } from '@/lib/logger';
import { decryptSession } from '@/lib/auth/crypto';
import { sessionCookieName } from '@/lib/auth/session-cookie';
import { KONBI_GRANT_COOKIE, openKonbiGrant, readKonbiSignInConfig, revokeKonbiCredential } from './sign-in';

/**
 * konbi: signing out of the account opened through Authelia deletes its app
 * password. Call before the slots' session cookies are deleted: another
 * account signing out (a second mailbox added by password) leaves it alone.
 */
export async function revokeKonbiGrantOf(
  cookieStore: Awaited<ReturnType<typeof cookies>>,
  slots: number[],
  all: boolean,
): Promise<void> {
  const grant = openKonbiGrant(cookieStore.get(KONBI_GRANT_COOKIE)?.value);
  if (!grant) return;
  const holdsIt = (slot: number) => {
    const token = cookieStore.get(sessionCookieName(slot))?.value;
    return !!token && decryptSession(token)?.username.toLowerCase() === grant.mailbox.toLowerCase();
  };
  if (!all && !slots.some(holdsIt)) return;
  cookieStore.delete(KONBI_GRANT_COOKIE);
  const config = readKonbiSignInConfig();
  if (!config) return;
  try {
    await revokeKonbiCredential(config, grant);
  } catch {
    // It expires on its own; signing out must not fail.
    logger.warn('konbi sign-in: app password not deleted; it expires on its own', { mailbox: grant.mailbox });
  }
}
