/**
 * konbi: one sign-in, Authelia's. The webmail has no password form of its own.
 *
 * The login page asks POST /api/auth/konbi. The server checks the browser's
 * Authelia cookie with Authelia itself (no header a client or a neighbour
 * could write is trusted), then uses a Stalwart master account once to make an
 * app password for that person's own mailbox. The page signs in with it like
 * any password. It expires after KONBI_SESSION_TTL_SEC; the next sign-in is
 * silent while the Authelia session lasts.
 *
 * Off unless all of these are set:
 *   KONBI_AUTHELIA_URL                 Authelia as the server reaches it
 *   KONBI_AUTHELIA_PUBLIC_URL          Authelia as the browser reaches it
 *   KONBI_WEBMAIL_URL                  this webmail's public origin
 *   KONBI_SIGN_IN_MASTER_USER          account with Stalwart's `impersonate` permission
 *   KONBI_SIGN_IN_MASTER_PASSWORD
 */
import { randomBytes } from 'node:crypto';
import { decryptPayload, encryptPayload } from '@/lib/auth/crypto';
import {
  callStalwart,
  createAppPassword,
  masterAuthHeader,
  revokeImpersonationCredential,
} from '@/lib/impersonation/app-password';
import { fetchJmapSession } from '@/lib/stalwart/jmap-api';

export const KONBI_SESSION_TTL_SEC = 12 * 60 * 60;
/** Every app password made here starts with this; only those are ever removed here. */
export const KONBI_DESCRIPTION_PREFIX = 'konbi sign-in ';
/** Sealed cookie naming this browser's app password, so signing out can delete it. */
export const KONBI_GRANT_COOKIE = 'konbi_sign_in';
export const AUTHELIA_COOKIE = 'authelia_session';

const AUTHELIA_TIMEOUT_MS = 10_000;

export interface KonbiSignInConfig {
  autheliaUrl: string;
  autheliaPublicUrl: string;
  webmailUrl: string;
  masterUser: string;
  masterPassword: string;
}

const trimmed = (url: string | undefined) => (url ?? '').trim().replace(/\/+$/, '');

export function readKonbiSignInConfig(env: NodeJS.ProcessEnv = process.env): KonbiSignInConfig | null {
  const config = {
    autheliaUrl: trimmed(env.KONBI_AUTHELIA_URL),
    autheliaPublicUrl: trimmed(env.KONBI_AUTHELIA_PUBLIC_URL),
    webmailUrl: trimmed(env.KONBI_WEBMAIL_URL),
    masterUser: env.KONBI_SIGN_IN_MASTER_USER ?? '',
    masterPassword: env.KONBI_SIGN_IN_MASTER_PASSWORD ?? '',
  };
  return Object.values(config).every(Boolean) ? config : null;
}

export type AutheliaAnswer =
  | { state: 'signed-in'; user: string; mailbox: string }
  | { state: 'signed-out' }
  | { state: 'refused' };

/**
 * Authelia's cookie from the request's Cookie header, exactly as sent. Its
 * values can hold `%`, which Next's `cookies()` decodes: it then hands over
 * another value, or none at all.
 */
export function autheliaCookie(header: string | null): string | undefined {
  for (const pair of header?.split(';') ?? []) {
    const at = pair.indexOf('=');
    if (at > 0 && pair.slice(0, at).trim() === AUTHELIA_COOKIE) return pair.slice(at + 1).trim();
  }
  return undefined;
}

/**
 * Ask Authelia who the browser's session cookie belongs to. 403 means signed
 * in but not allowed here; throws when Authelia can't be asked.
 */
export async function askAuthelia(
  config: KonbiSignInConfig,
  sessionCookie: string | undefined,
  clientIp: string,
): Promise<AutheliaAnswer> {
  // A cookie value never holds these; one that does is not forwarded.
  if (!sessionCookie || /[;,\s]/.test(sessionCookie)) return { state: 'signed-out' };
  const webmail = new URL(config.webmailUrl);
  const response = await fetch(`${config.autheliaUrl}/api/authz/forward-auth`, {
    headers: {
      Cookie: `${AUTHELIA_COOKIE}=${sessionCookie}`,
      'X-Forwarded-Method': 'GET',
      'X-Forwarded-Proto': webmail.protocol.slice(0, -1),
      'X-Forwarded-Host': webmail.host,
      'X-Forwarded-URI': '/',
      ...(/^[0-9a-fA-F.:]+$/.test(clientIp) ? { 'X-Forwarded-For': clientIp } : {}),
    },
    redirect: 'manual',
    cache: 'no-store',
    signal: AbortSignal.timeout(AUTHELIA_TIMEOUT_MS),
  });
  if (response.status === 403) return { state: 'refused' };
  if (response.status === 401 || (response.status >= 300 && response.status < 400)) return { state: 'signed-out' };
  if (response.status !== 200) throw new Error(`Authelia answered HTTP ${response.status}`);
  const user = response.headers.get('remote-user') ?? '';
  const mailbox = (response.headers.get('remote-email') ?? '').trim().toLowerCase();
  // An anonymous 200 (a bypass rule) names nobody.
  return user && mailbox ? { state: 'signed-in', user, mailbox } : { state: 'signed-out' };
}

/**
 * End the Authelia session the browser's cookie names. Throws when Authelia
 * can't be asked or refuses. Authelia picks the cookie's domain by the host
 * asked for, so its public one is named.
 */
export async function endAutheliaSession(
  config: KonbiSignInConfig,
  sessionCookie: string | undefined,
  clientIp: string,
): Promise<void> {
  if (!sessionCookie || /[;,\s]/.test(sessionCookie)) return;
  const authelia = new URL(config.autheliaPublicUrl);
  const response = await fetch(`${config.autheliaUrl}/api/logout`, {
    method: 'POST',
    headers: {
      Cookie: `${AUTHELIA_COOKIE}=${sessionCookie}`,
      'Content-Type': 'application/json',
      'X-Forwarded-Proto': authelia.protocol.slice(0, -1),
      'X-Forwarded-Host': authelia.host,
      ...(/^[0-9a-fA-F.:]+$/.test(clientIp) ? { 'X-Forwarded-For': clientIp } : {}),
    },
    body: '{}',
    redirect: 'manual',
    cache: 'no-store',
    signal: AbortSignal.timeout(AUTHELIA_TIMEOUT_MS),
  });
  if (response.status !== 200) throw new Error(`Authelia answered HTTP ${response.status}`);
}

/** `%` and `:` would change what the master login means. */
export function isMailboxAddress(mailbox: string, masterUser: string): boolean {
  return /^[^\s%:@,]+@[^\s%:@,]+$/.test(mailbox) && mailbox.toLowerCase() !== masterUser.toLowerCase();
}

interface StoredPassword {
  id: string;
  description?: string;
  createdAt?: string;
  expiresAt?: string | null;
}

/** The mailbox's app passwords made here, oldest first. */
async function ownPasswords(serverUrl: string, authHeader: string): Promise<StoredPassword[]> {
  const result = await callStalwart(serverUrl, authHeader, ['x:AppPassword/get', { ids: null }, '0']);
  return ((result.list as StoredPassword[] | undefined) ?? [])
    .filter((p) => p.id && p.description?.startsWith(KONBI_DESCRIPTION_PREFIX))
    .sort((a, b) => (a.createdAt ?? '').localeCompare(b.createdAt ?? ''));
}

async function destroy(serverUrl: string, authHeader: string, ids: string[]): Promise<void> {
  if (ids.length > 0) await callStalwart(serverUrl, authHeader, ['x:AppPassword/set', { destroy: ids }, '0']);
}

export interface KonbiCredential {
  id: string;
  username: string;
  secret: string;
}

/**
 * An expiring app password for `mailbox`. Expired ones made here are removed
 * first; when the mailbox is at its limit all the same, the oldest one made
 * here goes (that browser signs in again). The person's own are never touched.
 */
export async function openMailbox(
  config: KonbiSignInConfig,
  serverUrl: string,
  mailbox: string,
  now: Date = new Date(),
): Promise<KonbiCredential> {
  const authHeader = masterAuthHeader(mailbox, config.masterUser, config.masterPassword);
  const session = await fetchJmapSession(serverUrl, authHeader, { trusted: true });
  const username = (session as { username?: string } | null)?.username;
  if (!username || username.toLowerCase() !== mailbox.toLowerCase()) {
    throw new Error('The mail server did not open this mailbox');
  }
  const own = await ownPasswords(serverUrl, authHeader);
  const expired = own.filter((p) => p.expiresAt && Date.parse(p.expiresAt) <= now.getTime());
  await destroy(serverUrl, authHeader, expired.map((p) => p.id));

  const create = () => createAppPassword({
    serverUrl,
    authHeader,
    description: `${KONBI_DESCRIPTION_PREFIX}${now.toISOString().slice(0, 10)} ${randomBytes(4).toString('hex')}`,
    expiresAt: new Date(now.getTime() + KONBI_SESSION_TTL_SEC * 1000).toISOString().replace(/\.\d{3}Z$/, 'Z'),
  });
  let made: { id: string; secret: string };
  try {
    made = await create();
  } catch (error) {
    const oldest = own.find((p) => !expired.includes(p));
    if (!oldest) throw error;
    await destroy(serverUrl, authHeader, [oldest.id]);
    made = await create();
  }
  return { ...made, username };
}

export interface KonbiGrant {
  serverUrl: string;
  mailbox: string;
  credentialId: string;
}

export function sealKonbiGrant(grant: KonbiGrant): string {
  return encryptPayload({ ...grant }, 'konbi-sign-in');
}

export function openKonbiGrant(token: string | undefined): KonbiGrant | null {
  const payload = token ? decryptPayload(token, 'konbi-sign-in') : null;
  if (!payload) return null;
  const { serverUrl, mailbox, credentialId } = payload;
  return typeof serverUrl === 'string' && typeof mailbox === 'string' && typeof credentialId === 'string'
    ? { serverUrl, mailbox, credentialId }
    : null;
}

/** Delete the app password a grant names. */
export async function revokeKonbiCredential(config: KonbiSignInConfig, grant: KonbiGrant): Promise<void> {
  await revokeImpersonationCredential({
    serverUrl: grant.serverUrl,
    mailbox: grant.mailbox,
    masterUser: config.masterUser,
    masterPassword: config.masterPassword,
    id: grant.credentialId,
  });
}
