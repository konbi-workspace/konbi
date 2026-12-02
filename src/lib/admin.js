// Whether this person administers the server. Settings lists the Admin page only when it is
// true (konbi-bulwark's settings-app asks the slot's shouldShow); the service behind it checks
// again on every call. Version 0.2 has no service yet: the mock-up shows to whoever has it.
let admin = false;
export const isAdmin = () => admin;
export async function checkAdmin(/* api */) {
  admin = true;
  return admin;
}
