// Whether this person administers the server. Settings lists the Admin page only when it is
// true (konbi-bulwark's settings-app asks the slot's shouldShow, once the plugin has started);
// the service checks again on every call.
import { adminService } from './service.js';

let admin = false;
let consoles = [];
export const isAdmin = () => admin;
/** The servers' own consoles ({id, url}), for Home's Administration section. */
export const adminConsoles = () => consoles;
export async function checkAdmin(api) {
  try {
    const svc = await adminService(api);
    const me = svc ? await svc.whoami() : null;
    admin = !!me?.admin;
    consoles = admin && Array.isArray(me.consoles) ? me.consoles.filter((c) => /^https:\/\//.test(c?.url || '')) : [];
  } catch { admin = false; consoles = []; }
  return admin;
}
