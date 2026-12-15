// The team's pictures for the webmail: one reading, kept a few minutes.
import { accountService } from './service.js';

const KEEP_MS = 10 * 60_000;
export const toSrc = (b64) => (b64 ? `data:image/jpeg;base64,${b64}` : null);

export function createAvatars(api, now = Date.now) {
  let at = 0;
  let reading = null;
  const read = async () => {
    const svc = await accountService(api);
    if (!svc) throw new Error('no service');
    return (await svc.avatars()).avatars ?? {};
  };
  return async (email) => {
    if (!email) return null;
    if (!reading || now() - at > KEEP_MS) {
      at = now();
      reading = read().catch(() => { at = 0; return {}; });
    }
    return toSrc((await reading)[String(email).toLowerCase()]);
  };
}
