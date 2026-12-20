import { NextRequest, NextResponse } from 'next/server';
import { cookies } from 'next/headers';
import { logger } from '@/lib/logger';
import { getClientIP } from '@/lib/admin/session';
import { getCookieOptions } from '@/lib/oauth/cookie-config';
import { rejectCrossOriginRequest } from '@/lib/security/same-origin';
import { normalizeJmapServerUrl } from '@/lib/auth/verify-jmap-auth';
import { resolveImpersonationServerUrl } from '@/lib/impersonation/master-config';
import { recordLogin } from '@/lib/telemetry/login-tracker';
import {
  KONBI_GRANT_COOKIE,
  KONBI_SESSION_TTL_SEC,
  askAuthelia,
  autheliaCookie,
  endAutheliaSession,
  isMailboxAddress,
  openMailbox,
  readKonbiSignInConfig,
  sealKonbiGrant,
} from '@/lib/konbi/sign-in';

export const runtime = 'nodejs';

const NO_STORE = { 'Cache-Control': 'no-store, no-cache, must-revalidate' };

const answer = (body: Record<string, unknown>, status = 200) =>
  NextResponse.json(body, { status, headers: NO_STORE });

/**
 * konbi: POST - the sign-in for whoever holds the browser's Authelia session
 * (lib/konbi/sign-in.ts). Answers {serverUrl, username, password}, the
 * password an expiring app password of that mailbox, which the login page
 * signs in with. 401 when Authelia knows nobody, 403 when it refuses them,
 * 502 when Authelia or the mail server fails. 404 when not configured.
 */
export async function POST(request: NextRequest) {
  const config = readKonbiSignInConfig();
  if (!config) return new NextResponse('Not found', { status: 404 });
  // The answer holds a password: this page only.
  const crossOrigin = rejectCrossOriginRequest(request);
  if (crossOrigin) return crossOrigin;

  const ip = getClientIP(request);
  const cookieStore = await cookies();
  let who;
  try {
    who = await askAuthelia(config, autheliaCookie(request.headers.get('cookie')), ip);
  } catch (error) {
    logger.error('konbi sign-in: Authelia could not be asked', {
      error: error instanceof Error ? error.message : 'Unknown',
    });
    return answer({ error: 'sign_in_unavailable' }, 502);
  }
  if (who.state === 'signed-out') return answer({ error: 'signed_out' }, 401);
  if (who.state === 'refused') return answer({ error: 'refused' }, 403);
  if (!isMailboxAddress(who.mailbox, config.masterUser)) return answer({ error: 'refused' }, 403);

  const configured = await resolveImpersonationServerUrl();
  if (!configured) return answer({ error: 'sign_in_unavailable' }, 502);
  try {
    const serverUrl = normalizeJmapServerUrl(configured);
    const credential = await openMailbox(config, serverUrl, who.mailbox);
    cookieStore.set(
      KONBI_GRANT_COOKIE,
      sealKonbiGrant({ serverUrl, mailbox: credential.username, credentialId: credential.id }),
      { ...getCookieOptions(), maxAge: KONBI_SESSION_TTL_SEC },
    );
    logger.info('konbi sign-in', { event: 'konbi_sign_in', user: who.user, mailbox: who.mailbox, ip });
    void recordLogin(credential.username, serverUrl);
    return answer({ serverUrl, username: credential.username, password: credential.secret });
  } catch (error) {
    // The status only: Stalwart's answer can hold the new password.
    logger.error('konbi sign-in: the mailbox could not be opened', {
      mailbox: who.mailbox,
      status: error instanceof Error && 'status' in error && typeof error.status === 'number' ? error.status : null,
    });
    return answer({ error: 'mailbox_unavailable' }, 502);
  }
}

/**
 * konbi: DELETE - end the browser's Authelia session, as the first step of a
 * sign-out: another tab noticing the sign-out then finds nobody to sign back in.
 */
export async function DELETE(request: NextRequest) {
  const config = readKonbiSignInConfig();
  if (!config) return new NextResponse('Not found', { status: 404 });
  const crossOrigin = rejectCrossOriginRequest(request);
  if (crossOrigin) return crossOrigin;
  try {
    await endAutheliaSession(config, autheliaCookie(request.headers.get('cookie')), getClientIP(request));
  } catch (error) {
    logger.error('konbi sign-out: the Authelia session could not be ended', {
      error: error instanceof Error ? error.message : 'Unknown',
    });
    return answer({ error: 'sign_out_unavailable' }, 502);
  }
  return answer({ ended: true });
}
