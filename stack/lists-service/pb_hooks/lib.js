// konbi Lists. People are who the webmail signed in (their address); places (restaurants) have
// members, "staff" who fill lists in and "manager" who also follow and change them. The people
// named in LISTS_ADMINS see every place, make places and name their members.
const templates = require(`${__hooks}/templates.js`);

const SECRET = $os.getenv("LISTS_PROVISION_SECRET");
const DOMAIN = $os.getenv("MAIL_DOMAIN");
const ADMINS = $os.getenv("LISTS_ADMINS").toLowerCase().split(",").map((s) => s.trim()).filter(Boolean);
const ORIGIN = "http://lists-service:8090";

class No { constructor(code, error) { this.code = code; this.error = error; } }
const bad = (error) => new No(400, error || "bad request");

const keyOf = (email) => `${email}:${$security.hs256(`key:${email}`, SECRET)}`;
const address = (name) => {
  const n = String(name || "").trim().toLowerCase();
  const full = n.includes("@") ? n : `${n}@${DOMAIN}`;
  return /^[a-z0-9._+-]{1,64}@[a-z0-9.-]{1,120}$/.test(full) ? full : "";
};
const short = (email) => email.split("@")[0];

function provision(e) {
  const body = toString(e.request.body);
  if (SECRET.length < 32) return e.json(503, { error: "not configured" });
  if (!$security.equal($security.hs256(body, SECRET), e.request.header.get("X-Provision-Signature"))) return e.json(401, { error: "bad signature" });
  const asked = JSON.parse(body);
  if (Math.abs(Date.now() / 1000 - Number(asked.ts)) > 120) return e.json(401, { error: "stale" });
  if (asked.pluginId !== "lists" || asked.credentialId !== "service") return e.json(404, { error: "unknown credential" });
  const email = address(asked.username);
  if (!email) return e.json(403, { error: "no access" });
  return e.json(200, { secret: keyOf(email), origin: ORIGIN, username: email });
}

// ---- records -------------------------------------------------------------------------------
const find = (collection, filter, sort, params) => $app.findRecordsByFilter(collection, filter || "id != ''", sort || "", 0, 0, params || {});
const byId = (collection, id) => { try { return $app.findRecordById(collection, String(id || "-")); } catch (_) { throw new No(404, "gone"); } };
const parsed = (record, field) => { try { return JSON.parse(record.getString(field)) || []; } catch (_) { return []; } };
function save(collection, values, id) {
  const record = id ? byId(collection, id) : new Record($app.findCollectionByNameOrId(collection));
  for (const key in values) record.set(key, values[key]);
  $app.save(record);
  return record;
}

const listOut = (r) => ({ id: r.id, place: r.getString("place"), name: r.getString("name"), kind: r.getString("kind"), due: r.getString("due"), items: parsed(r, "items") });
const runOut = (r) => ({ id: r.id, list: r.getString("list"), place: r.getString("place"), day: r.getString("day"), time: r.getString("time"), by: r.getString("name"), note: r.getString("note"), issues: parsed(r, "issues"), photo: r.getBool("photo") });

/** The places this person sees, with their role in each. */
function placesOf(me) {
  const mine = {};
  for (const m of find("members", "email = {:email}", "", { email: me.email })) mine[m.getString("place")] = m.getString("role");
  return find("places", "", "name").filter((p) => me.admin || mine[p.id]).map((p) => ({ id: p.id, name: p.getString("name"), role: me.admin ? "manager" : mine[p.id] }));
}
function placeFor(me, id, manage) {
  const place = placesOf(me).find((p) => p.id === String(id));
  if (!place || (manage && place.role !== "manager")) throw new No(403, "not yours");
  return place;
}
const listsOf = (place) => find("lists", "place = {:place} && archived = false", "due,name", { place }).map(listOut);
const runsSince = (place, day) => find("runs", "place = {:place} && day >= {:day}", "created", { place, day }).map(runOut);

// ---- days ----------------------------------------------------------------------------------
const DAY = /^\d{4}-\d\d-\d\d$/, TIME = /^([01]\d|2[0-3]):[0-5]\d$/;
const shift = (day, n) => new Date(Date.parse(`${day}T12:00:00Z`) + n * 86400000).toISOString().slice(0, 10);
/** The person's own day and hour (their zone), no further than the world's zones from ours. */
function clock(q) {
  const day = String(q.day || ""), time = String(q.time || "");
  if (!DAY.test(day) || !TIME.test(time) || Math.abs(Date.parse(`${day}T12:00:00Z`) - Date.now()) > 2 * 86400000) throw bad("day");
  return { day, time };
}

// ---- what is wrong in a filled list --------------------------------------------------------
function judge(items, answers) {
  const kept = {}, issues = [];
  let unticked = 0;
  for (const item of items) {
    const value = answers ? answers[item.id] : undefined;
    if (item.type === "check") {
      kept[item.id] = value === true;
      if (value !== true) unticked++;
    } else if (item.type === "text") {
      kept[item.id] = String(value || "").trim().slice(0, 1000);
      if (item.required && !kept[item.id]) throw bad("missing");
    } else {
      const n = value === "" || value === null || value === undefined ? null : Number(value);
      if (n !== null && !isFinite(n)) throw bad("number");
      kept[item.id] = n;
      if (n === null) unticked++;
      else if ((item.min !== null && item.min !== undefined && n < item.min) || (item.max !== null && item.max !== undefined && n > item.max)) issues.push(`${item.label} : ${n}${item.type === "temp" ? " °C" : ""}`);
    }
  }
  if (unticked) issues.unshift(`${unticked} point${unticked > 1 ? "s" : ""} non fait${unticked > 1 ? "s" : ""}`);
  return { kept, issues };
}

// ---- what the app asks ---------------------------------------------------------------------
function cleanList(raw) {
  const name = String(raw.name || "").trim().slice(0, 80);
  const kind = raw.kind === "report" ? "report" : "checklist";
  const due = kind === "checklist" && TIME.test(raw.due) ? raw.due : "";
  const num = (v) => (v === "" || v === null || v === undefined || !isFinite(Number(v)) ? null : Number(v));
  const items = (Array.isArray(raw.items) ? raw.items : []).slice(0, 60).map((i, n) => {
    const type = ["check", "temp", "number", "text"].includes(i.type) ? i.type : "check";
    const item = { id: typeof i.id === "string" && /^[a-z0-9]{1,12}$/.test(i.id) ? i.id : `i${n}${$security.randomStringWithAlphabet(5, "abcdefghijklmnopqrstuvwxyz0123456789")}`, type, label: String(i.label || "").trim().slice(0, 120) };
    if (type === "temp" || type === "number") { item.min = num(i.min); item.max = num(i.max); }
    if (type === "text" && i.required) item.required = true;
    return item;
  }).filter((i) => i.label);
  if (!name || !items.length) throw bad("empty");
  return { name, kind, due, items };
}

const OPS = {
  /** Everything "today" needs, and what the other screens start from. */
  view(me, q) {
    const now = clock(q);
    const places = placesOf(me);
    const out = places.map((place) => {
      const runs = runsSince(place.id, now.day).filter((r) => r.day === now.day);
      const lists = listsOf(place.id).map((list) => {
        const run = runs.filter((r) => r.list === list.id).pop() || null;
        const state = run ? (run.issues.length ? "alert" : "done") : list.due && now.time > list.due ? "late" : "todo";
        return { ...list, run, state };
      });
      return { ...place, lists };
    });
    return { me: { email: me.email, admin: me.admin }, places: out };
  },

  submit(me, q) {
    const now = clock(q);
    const list = listOut(byId("lists", q.list));
    placeFor(me, list.place);
    const { kept, issues } = judge(list.items, q.answers);
    const photo = typeof q.photo === "string" && q.photo ? q.photo : "";
    if (photo && (!/^data:image\/jpeg;base64,[A-Za-z0-9+/=]+$/.test(photo) || photo.length > 1400000)) throw bad("photo");
    const member = find("members", "email = {:email} && place = {:place}", "", { email: me.email, place: list.place })[0];
    const run = save("runs", { list: list.id, place: list.place, day: now.day, time: now.time, email: me.email, name: member ? short(member.getString("email")) : short(me.email), answers: kept, issues, note: String(q.note || "").trim().slice(0, 1000), photo: !!photo });
    if (photo) save("photos", { run: run.id, data: photo });
    return { issues };
  },

  /** Seven days of the places this person manages. */
  follow(me, q) {
    const now = clock(q);
    const days = [6, 5, 4, 3, 2, 1, 0].map((n) => shift(now.day, -n));
    const places = placesOf(me).filter((p) => p.role === "manager").map((place) => {
      const lists = listsOf(place.id), checklists = lists.filter((l) => l.kind === "checklist");
      const runs = runsSince(place.id, days[0]);
      let done = 0, due = 0;
      // Nothing was expected before the place was made (or first filled in).
      const made = byId("places", place.id).getString("created").slice(0, 10);
      const start = runs.reduce((first, r) => (r.day < first ? r.day : first), made);
      const week = days.map((day) => {
        const of = checklists.map((l) => runs.filter((r) => r.day === day && r.list === l.id).pop()).filter(Boolean);
        const expected = day < start ? 0 : day === now.day ? checklists.filter((l) => l.due && now.time > l.due || of.some((r) => r.list === l.id)).length : checklists.length;
        done += of.length; due += expected;
        const state = !expected ? "none" : of.length < expected ? (of.length ? "warn" : "bad") : of.some((r) => r.issues.length) ? "warn" : "ok";
        return { day, state };
      });
      const byList = {};
      for (const l of lists) byList[l.id] = l;
      const latest = runs.filter((r) => r.issues.length || r.note || r.photo).slice(-8).reverse()
        .map((r) => ({ ...r, list: byList[r.list] ? byList[r.list].name : "" }));
      return { id: place.id, name: place.name, done, due, week, latest };
    });
    return { places };
  },

  photo(me, q) {
    const run = byId("runs", q.run);
    placeFor(me, run.getString("place"));
    const photo = find("photos", "run = {:run}", "", { run: run.id })[0];
    return { data: photo ? photo.getString("data") : "" };
  },

  /** Rows for a spreadsheet: the last `days` days of the places this person manages. */
  export(me, q) {
    const now = clock(q);
    const since = shift(now.day, 1 - Math.min(Math.max(Number(q.days) || 30, 1), 366));
    const rows = [["Lieu", "Date", "Heure", "Liste", "Par", "Alertes", "Remarque", "Réponses"]];
    for (const place of placesOf(me).filter((p) => p.role === "manager")) {
      const lists = {};
      for (const l of find("lists", "place = {:place}", "", { place: place.id }).map(listOut)) lists[l.id] = l;
      for (const record of find("runs", "place = {:place} && day >= {:day}", "day,time", { place: place.id, day: since })) {
        const run = runOut(record), list = lists[run.list];
        if (!list) continue;
        const answers = parsed(record, "answers");
        const said = list.items.map((i) => { const v = answers[i.id]; return `${i.label}: ${v === true ? "oui" : v === false ? "non" : v === null || v === undefined || v === "" ? "-" : v}`; }).join(" ; ");
        rows.push([place.name, run.day, run.time, list.name, run.by, run.issues.join(" ; "), run.note, said]);
      }
    }
    return { rows };
  },

  /** The ready-made lists. */
  templates() {
    return { templates: templates.map((t) => ({ ...t, items: t.items.map((i, n) => ({ id: `i${n}`, ...i })) })) };
  },

  "list.save"(me, q) {
    const raw = q.list || {};
    const place = raw.id ? byId("lists", raw.id).getString("place") : String(raw.place || "");
    placeFor(me, place, true);
    save("lists", { ...cleanList(raw), place }, raw.id);
    return {};
  },
  /** Kept, out of sight: what was filled in stays readable. */
  "list.remove"(me, q) {
    const list = byId("lists", q.id);
    placeFor(me, list.getString("place"), true);
    save("lists", { archived: true }, list.id);
    return {};
  },

  team(me, q) {
    placeFor(me, q.place, true);
    return { members: find("members", "place = {:place}", "email", { place: String(q.place) }).map((m) => ({ email: m.getString("email"), role: m.getString("role") })) };
  },
  "place.add"(me, q) {
    if (!me.admin) throw new No(403, "not yours");
    const name = String(q.name || "").trim().slice(0, 80);
    if (!name) throw bad("empty");
    const place = save("places", { name });
    if (q.starter) for (const t of templates.filter((x) => ["ouverture", "midi", "soir", "fermeture", "livraison", "incident"].includes(x.id))) save("lists", { ...cleanList(t), place: place.id });
    return { id: place.id };
  },
  "place.remove"(me, q) {
    if (!me.admin) throw new No(403, "not yours");
    const place = byId("places", q.id);
    for (const run of find("runs", "place = {:place}", "", { place: place.id })) {
      for (const photo of find("photos", "run = {:run}", "", { run: run.id })) $app.delete(photo);
      $app.delete(run);
    }
    for (const collection of ["lists", "members"]) for (const r of find(collection, "place = {:place}", "", { place: place.id })) $app.delete(r);
    $app.delete(place);
    return {};
  },
  "member.set"(me, q) {
    placeFor(me, q.place, true);
    const email = address(q.email);
    if (!email) throw bad("address");
    const found = find("members", "email = {:email} && place = {:place}", "", { email, place: String(q.place) })[0];
    save("members", { email, place: String(q.place), role: q.role === "manager" ? "manager" : "staff" }, found && found.id);
    return {};
  },
  "member.remove"(me, q) {
    placeFor(me, q.place, true);
    for (const m of find("members", "email = {:email} && place = {:place}", "", { email: address(q.email), place: String(q.place) })) $app.delete(m);
    return {};
  },
};

function api(e) {
  const key = String(e.request.header.get("Authorization")).replace(/^Bearer /, "");
  const email = key.split(":")[0];
  if (SECRET.length < 32 || !email || !$security.equal(keyOf(email), key)) return e.json(401, { error: "bad key" });
  try {
    const asked = JSON.parse(toString(e.request.body, 2000000));
    if (!Object.prototype.hasOwnProperty.call(OPS, asked.op)) throw bad();
    return e.json(200, OPS[asked.op]({ email, admin: ADMINS.includes(email) }, asked));
  } catch (error) {
    if (error instanceof No) return e.json(error.code, { error: error.error });
    console.log("lists:", String(error).slice(0, 300));
    return e.json(502, { error: "unavailable" });
  }
}

module.exports = { provision, api };
