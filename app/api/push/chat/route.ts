// konbi: what the worker's Chat notification says, and where its click goes. The push signal
// carries nothing (it goes through an outside relay): the worker asks here, with the login's
// own cookies, and chat-service answers from that person's Chat notifications.
import { cookies } from 'next/headers';
import { NextRequest, NextResponse } from 'next/server';
import { MAX_ACCOUNT_SLOTS } from '@/lib/account-utils';
import { readPushAuthContext } from '@/lib/stalwart/push-auth-context';
import { renewPushAuthHeader } from '@/lib/stalwart/push-token-renewal';
import { fetchJmapServer, isTrustedJmapServerUrl } from '@/lib/stalwart/server-fetch';
import { forwardedClientHeaders, loginClientAddress } from '@/lib/auth/client-address';
import { serverDevicePolicy } from '@/lib/admin/server-device-policy';
import { provisionConfig, sign } from '@/lib/plugin-secrets/provision';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

const TIMEOUT_MS = 5_000;
const answer = (body: unknown, status = 200) => NextResponse.json(body, { status, headers: { 'Cache-Control': 'no-store' } });

export async function GET(request: NextRequest) {
  // It may renew a login's token: only the worker's own, same-origin fetch.
  const fetchSite = request.headers.get('sec-fetch-site');
  if (fetchSite && fetchSite !== 'same-origin') return answer({ error: 'Cross-origin request' }, 403);
  const service = provisionConfig()?.services['chat/tickets'];
  if (!service) return answer({ error: 'No Chat' }, 404);
  try {
    const login = request.nextUrl.searchParams.get('login')?.toLowerCase();
    const store = await cookies();
    const found = [];
    for (let slot = 0; slot < MAX_ACCOUNT_SLOTS; slot++) {
      const ctx = await readPushAuthContext(store, slot);
      if (ctx) found.push({ slot, ctx });
    }
    // The push names the login that registered it; without a name, only a single login is safe.
    const mine = login
      ? found.filter(({ ctx }) => ctx.username.toLowerCase() === login || ctx.accountName?.toLowerCase() === login)
      : found;
    if (mine.length !== 1) return answer({ error: 'Not authenticated' }, 401);
    const { slot, ctx } = mine[0];
    const serverUrl = ctx.serverUrl.replace(/\/+$/, '');
    const trusted = await isTrustedJmapServerUrl(serverUrl);
    const forwarded = forwardedClientHeaders(loginClientAddress(request));
    const session = (authHeader: string) => fetchJmapServer(`${serverUrl}/.well-known/jmap`, {
      headers: { Authorization: authHeader, ...forwarded },
    }, trusted);
    let authHeader = ctx.authHeader;
    let res = await session(authHeader);
    if (res.status === 401) {
      const renewed = await renewPushAuthHeader(store, slot, ctx, request.nextUrl.basePath);
      if (renewed) res = await session(authHeader = renewed);
    }
    // The cookies say who it is only once the mail server has accepted them.
    if (!res.ok) return answer({ error: 'Not authenticated' }, 401);

    const redacted = request.nextUrl.searchParams.get('locked') === '1' || await serverDevicePolicy({
      serverUrl, authHeader, username: ctx.username, accountName: ctx.accountName, trusted,
    }).then((devices) => devices.pushWithoutContent, () => true);

    const body = JSON.stringify({ username: ctx.username, ts: Math.floor(Date.now() / 1000) });
    const latest = await fetch(service.url.replace(/\/provision$/, '/latest'), {
      method: 'POST', body, redirect: 'manual', signal: AbortSignal.timeout(TIMEOUT_MS),
      headers: { 'content-type': 'application/json', 'x-provision-signature': sign(service.secret, body) },
    });
    if (!latest.ok) return answer({ error: 'Chat unavailable' }, 502);
    const note = await latest.json() as { title?: string; body?: string; path?: string; room?: string; more?: number };
    // "Without sender and subject", or a locked app: the place only, not a word about it.
    return answer(redacted ? { path: note.path, room: note.room } : note);
  } catch {
    return answer({ error: 'Chat unavailable' }, 502);
  }
}
