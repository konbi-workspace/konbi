import { apiFetch } from '@/lib/browser-navigation';

/** konbi: Authelia's sign-out page, which comes back to this webmail. */
export function autheliaSignOutUrl(autheliaUrl: string): string {
  return `${autheliaUrl}/logout?rd=${encodeURIComponent(`${window.location.origin}/`)}`;
}

/**
 * konbi: end the Authelia session before anything of the sign-out shows to
 * other tabs. One that noticed first would sign straight back in. Never stops
 * the sign-out: Authelia's sign-out page, visited last, tries again.
 */
export async function endAutheliaSessionFirst(): Promise<void> {
  try {
    const res = await apiFetch('/api/auth/konbi', { method: 'DELETE', keepalive: true, signal: AbortSignal.timeout(5000) });
    if (!res.ok) console.warn(`[auth] Authelia session not ended yet: HTTP ${res.status}`);
  } catch (err) {
    console.warn('[auth] Authelia session not ended yet:', err);
  }
}
