/// <reference path="../pb_data/types.d.ts" />
// konbi Lists: PocketBase keeps the data, these two routes are all it answers to (README, "Lists").
//   POST /provision  Bulwark's plugin proxy, signed with LISTS_PROVISION_SECRET -> {secret, origin}
//   POST /konbi      Authorization: Bearer <that key>   {op, ...}               the plugin
// Everything else of PocketBase (its API, its dashboard) is closed. Handlers run apart from each
// other: each one requires lib.js itself.

routerUse((e) => {
  const path = e.request.url.path;
  if (path === "/provision" || path === "/konbi" || path === "/api/health") return e.next();
  return e.json(404, { error: "not found" });
});

routerAdd("POST", "/provision", (e) => require(`${__hooks}/lib.js`).provision(e));
routerAdd("POST", "/konbi", (e) => require(`${__hooks}/lib.js`).api(e));
