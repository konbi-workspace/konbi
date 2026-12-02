// Whether this person administers the server. Settings lists the Admin page only when it is
// true (konbi-bulwark's settings-app asks the slot's shouldShow, once the plugin has started);
// the service checks again on every call.
import { adminService } from './service.js';

let admin = false;
export const isAdmin = () => admin;
export async function checkAdmin(api) {
  try {
    const svc = await adminService(api);
    admin = !!svc && !!(await svc.whoami())?.admin;
  } catch { admin = false; }
  return admin;
}
