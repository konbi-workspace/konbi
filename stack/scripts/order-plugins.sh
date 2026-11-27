#!/bin/sh
# Order of the plugin pages in Bulwark's app bar (lip, 2026-11-27): after the built-in apps,
# Contacts, then Tasks, Drive, Photos. Bulwark lists pages in its plugin registry's order;
# an update keeps a plugin's place, so run this once after installing a new plugin.
# Usage: scripts/order-plugins.sh [ids...]   (default: contacts-crm tasks drive photos)
set -e
cd "$(dirname "$0")/.."
ORDER="${*:-contacts-crm tasks drive photos}"
docker compose exec -T -e ORDER="$ORDER" bulwark node -e '
const fs = require("fs"); const f = "/app/data/admin/plugins/registry.json";
const r = JSON.parse(fs.readFileSync(f, "utf8")); const want = process.env.ORDER.split(/\s+/);
const rank = (p) => { const i = want.indexOf(p.id); return i < 0 ? want.length : i; };
r.plugins.sort((a, b) => rank(a) - rank(b));
fs.writeFileSync(f + ".tmp", JSON.stringify(r, null, 2)); fs.renameSync(f + ".tmp", f);
console.log("plugin order:", r.plugins.map((p) => p.id).join(", "));'
docker compose restart bulwark >/dev/null
