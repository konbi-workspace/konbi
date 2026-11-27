/**
 * Automatic per-user credentials (konbi). For an integrated stack: when a user
 * credential is missing, the server asks a trusted provisioning service for this
 * user's key and stores it, so nobody has to "connect" anything.
 *
 * Configured by the administrator only, through the environment:
 *   PLUGIN_PROVISION_SECRET  shared secret (>= 32 chars) that signs each request
 *   PLUGIN_PROVISION         JSON {"<pluginId>/<credentialId>": "<service URL>", ...}
 *
 * The request is POST {pluginId, credentialId, username, ts} with
 * X-Provision-Signature: hex HMAC-SHA256(secret, body). `username` is the
 * account Stalwart authenticated for this session; a plugin can't choose it.
 * The answer is {secret, origin, username?}; origin must be the credential's
 * declared server when the manifest fixes one. Failures are remembered for a
 * minute so a missing service isn't hammered.
 */
import { createHmac } from 'node:crypto';
import { declaredUserCredential } from './known-plugins';
import { credentialOrigin } from './credentials';
import { getUserCredential, putUserCredential, type VaultUser } from './vault';

const FAIL_TTL_MS = 60_000;
const TIMEOUT_MS = 20_000;
const failures = new Map<string, number>();
const inflight = new Map<string, Promise<boolean>>();

export function provisionConfig(env: NodeJS.ProcessEnv = process.env): { secret: string; services: Record<string, string> } | null {
  const secret = env.PLUGIN_PROVISION_SECRET ?? '';
  if (secret.length < 32 || !env.PLUGIN_PROVISION) return null;
  let raw: unknown;
  try { raw = JSON.parse(env.PLUGIN_PROVISION); } catch { return null; }
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return null;
  const services: Record<string, string> = {};
  for (const [k, v] of Object.entries(raw as Record<string, unknown>)) {
    if (typeof v !== 'string' || !/^[a-z0-9._-]+\/[a-zA-Z0-9._-]+$/.test(k)) continue;
    try { const u = new URL(v); if (u.protocol === 'http:' || u.protocol === 'https:') services[k] = u.toString(); } catch { /* skip */ }
  }
  return { secret, services };
}

export function sign(secret: string, body: string): string {
  return createHmac('sha256', secret).update(body).digest('hex');
}

export function canProvision(pluginId: string, credentialId: string): boolean {
  return !!provisionConfig()?.services[`${pluginId}/${credentialId}`];
}

/** Gets and stores the user's key when it's missing. true when one is stored now. */
export function provisionUserCredential(user: VaultUser, pluginId: string, credentialId: string,
  fetcher: typeof fetch = fetch): Promise<boolean> {
  const config = provisionConfig();
  const url = config?.services[`${pluginId}/${credentialId}`];
  if (!config || !url) return Promise.resolve(false);
  const key = `${user.username}\u0000${user.serverUrl}\u0000${pluginId}/${credentialId}`;
  const failed = failures.get(key);
  if (failed && Date.now() - failed < FAIL_TTL_MS) return Promise.resolve(false);
  const running = inflight.get(key);
  if (running) return running;
  const job = (async () => {
    try {
      if (await getUserCredential(user, pluginId, credentialId)) return true;
      const spec = await declaredUserCredential(pluginId, credentialId);
      if (!spec) return false;
      const body = JSON.stringify({ pluginId, credentialId, username: user.username, ts: Math.floor(Date.now() / 1000) });
      const res = await fetcher(url, {
        method: 'POST', body, redirect: 'manual', signal: AbortSignal.timeout(TIMEOUT_MS),
        headers: { 'content-type': 'application/json', 'x-provision-signature': sign(config.secret, body) },
      });
      if (!res.ok) { failures.set(key, Date.now()); return false; }
      const data = await res.json() as { secret?: unknown; origin?: unknown; username?: unknown };
      const origin = typeof data.origin === 'string' ? credentialOrigin(data.origin) : null;
      if (typeof data.secret !== 'string' || !data.secret || !origin) { failures.set(key, Date.now()); return false; }
      if (spec.origin && credentialOrigin(spec.origin) !== origin) { failures.set(key, Date.now()); return false; }
      await putUserCredential(user, pluginId, credentialId, {
        origin, inject: spec.inject, label: spec.label ?? credentialId, secret: data.secret,
        ...(typeof data.username === 'string' && data.username ? { username: data.username } : {}),
      });
      failures.delete(key);
      return true;
    } catch {
      failures.set(key, Date.now());
      return false;
    } finally {
      inflight.delete(key);
    }
  })();
  inflight.set(key, job);
  return job;
}

/** Every provisionable credential of a plugin, before its accounts are listed. */
export async function provisionPluginCredentials(user: VaultUser, pluginId: string): Promise<void> {
  const config = provisionConfig();
  if (!config) return;
  const ids = Object.keys(config.services).filter((k) => k.startsWith(`${pluginId}/`)).map((k) => k.slice(pluginId.length + 1));
  await Promise.all(ids.map((id) => provisionUserCredential(user, pluginId, id)));
}

export function resetProvision(): void { failures.clear(); inflight.clear(); }
