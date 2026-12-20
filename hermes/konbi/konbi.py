#!/usr/bin/env python3
"""konbi for Hermes, with its own account: calendar, tasks, contacts, Drive, Photos, Mémos. Reads and adds;
nothing here deletes. `konbi.py <app> <command> --help`."""
import argparse, base64, datetime as dt, json, mimetypes, os, sys, urllib.error, urllib.parse, urllib.request, uuid

E = dict(l.rstrip("\n").split("=", 1) for l in open("/opt/data/.env") if "=" in l and l[0] != "#")

def call(url, headers, body=None, method=None, raw=False):
    req = urllib.request.Request(url, body, headers, method=method)
    try:
        with urllib.request.urlopen(req, timeout=120) as r:
            data = r.read()
    except urllib.error.HTTPError as e:
        sys.exit(f"{method or 'GET'} {url.split('?')[0]}: HTTP {e.code} {e.read()[:300].decode(errors='replace')}")
    return data if raw else json.loads(data or b"{}")

def show(value): print(json.dumps(value, ensure_ascii=False, indent=1))

def save(data, out):
    with open(out, "wb") as f: f.write(data)
    print(f"saved {out} ({len(data)} bytes)")

def multipart(fields, name, path):
    mark = uuid.uuid4().hex
    body = b"".join(f'--{mark}\r\nContent-Disposition: form-data; name="{k}"\r\n\r\n{v}\r\n'.encode() for k, v in fields.items())
    kind = mimetypes.guess_type(path)[0] or "application/octet-stream"
    filename = os.path.basename(path).replace('"', "_")
    body += f'--{mark}\r\nContent-Disposition: form-data; name="{name}"; filename="{filename}"\r\nContent-Type: {kind}\r\n\r\n'.encode()
    body += open(path, "rb").read() + f"\r\n--{mark}--\r\n".encode()
    return body, f"multipart/form-data; boundary={mark}"

# ---- calendar and contacts (JMAP): every account the session shows, so what is shared appears too ----
def jmap(capability):
    auth = {"Authorization": "Basic " + base64.b64encode(f"{E['EMAIL_ADDRESS']}:{E['EMAIL_PASSWORD']}".encode()).decode(),
            "Content-Type": "application/json"}
    session = call(E["KONBI_JMAP_URL"], auth)
    accounts = {i: a["name"] for i, a in session["accounts"].items() if capability in a.get("accountCapabilities", {})}
    def request(account, method, args):
        body = {"using": ["urn:ietf:params:jmap:core", capability], "methodCalls": [[method, {"accountId": account, **args}, "0"]]}
        name, result, _ = call(session["apiUrl"], auth, json.dumps(body).encode())["methodResponses"][0]
        if name == "error" or result.get("notCreated"): sys.exit(f"{method}: {result}")
        return result
    return accounts, request

CAL = "urn:ietf:params:jmap:calendars"
CARD = "urn:ietf:params:jmap:contacts"

def calendar_list(a):
    accounts, req = jmap(CAL)
    show([{"account": who, "accountId": acc, "id": c["id"], "name": c["name"]}
          for acc, who in accounts.items() for c in req(acc, "Calendar/get", {})["list"]])

def calendar_events(a):
    accounts, req = jmap(CAL)
    start = dt.datetime.now().replace(hour=0, minute=0, second=0, microsecond=0)
    window = {"after": start.isoformat(), "before": (start + dt.timedelta(days=a.days)).isoformat()}
    out = []
    for acc, who in accounts.items():
        ids = req(acc, "CalendarEvent/query", {"filter": window, "expandRecurrences": True, "timeZone": a.zone})["ids"]
        if ids:
            for e in req(acc, "CalendarEvent/get", {"ids": ids})["list"]:
                out.append({"account": who, **{k: e[k] for k in ("title", "start", "timeZone", "duration", "description", "locations") if k in e}})
    show(sorted(out, key=lambda e: e.get("start", "")))

def calendar_add(a):
    accounts, req = jmap(CAL)
    acc = a.account or next(i for i, who in accounts.items() if who == E["EMAIL_ADDRESS"])
    cal = a.calendar or req(acc, "Calendar/get", {})["list"][0]["id"]
    event = {"@type": "Event", "calendarIds": {cal: True}, "title": a.title, "start": a.start, "timeZone": a.zone, "duration": a.duration}
    show(req(acc, "CalendarEvent/set", {"create": {"e": event}})["created"])

def contacts_search(a):
    accounts, req = jmap(CARD)
    out = []
    for acc, who in accounts.items():
        for c in req(acc, "ContactCard/get", {"ids": None})["list"]:
            card = {"account": who, "name": (c.get("name") or {}).get("full") or " ".join(p.get("value", "") for p in (c.get("name") or {}).get("components", [])),
                    "emails": [x.get("address") for x in (c.get("emails") or {}).values()],
                    "phones": [x.get("number") for x in (c.get("phones") or {}).values()]}
            if a.query.lower() in json.dumps(card, ensure_ascii=False).lower(): out.append(card)
    show(out)

# ---- tasks (Tasks app): calendar objects of type Task, in Hermes' own lists and those shared with it ----
TASK = ["id", "@type", "title", "description", "progress", "due", "calendarIds"]

def task_objects(req, acc):
    ids = req(acc, "CalendarEvent/query", {"limit": 1000})["ids"]
    found = req(acc, "CalendarEvent/get", {"ids": ids, "properties": TASK})["list"] if ids else []
    return [t for t in found if (t.get("@type") or "").lower() == "task"
            or t.get("@type") != "Event" and any(k in t for k in ("due", "progress"))]

def tasks_list(a):
    accounts, req = jmap(CAL)
    out = []
    for acc, who in accounts.items():
        names = {c["id"]: c["name"] for c in req(acc, "Calendar/get", {})["list"]}
        for t in task_objects(req, acc):
            progress = t.get("progress") or "needs-action"
            if a.all or progress not in ("completed", "cancelled"):
                out.append({"account": who, "accountId": acc, "id": t["id"], "list": [names.get(i, i) for i in t.get("calendarIds", {})],
                            "title": t.get("title"), "progress": progress, "due": t.get("due"), "description": t.get("description")})
    show(sorted(out, key=lambda t: t["due"] or "9"))

def task_fields(a):
    fields = {"title": a.title, "description": a.text, "progress": getattr(a, "progress", None),
              "due": a.due and a.due[:10] + "T00:00:00"}
    return {k: v for k, v in fields.items() if v is not None} | ({"showWithoutTime": True} if a.due else {})

def tasks_add(a):
    accounts, req = jmap(CAL)
    lists = [(acc, c["id"]) for acc, who in accounts.items() if a.account in (None, acc, who)
             for c in req(acc, "Calendar/get", {})["list"] if c["name"] == a.list]
    if len(lists) != 1: sys.exit(f"{len(lists)} lists named {a.list!r}: see `calendar list`, and give --account")
    acc, cal = lists[0]
    task = {"@type": "Task", "uid": str(uuid.uuid4()), "calendarIds": {cal: True}, **task_fields(a)}
    show(req(acc, "CalendarEvent/set", {"create": {"t": task}})["created"]["t"])

def tasks_update(a):
    accounts, req = jmap(CAL)
    acc = a.account or next(i for i, who in accounts.items() if who == E["EMAIL_ADDRESS"])
    if a.id not in {t["id"] for t in task_objects(req, acc)}: sys.exit("no task of that id in this account: see `tasks list`")
    done = req(acc, "CalendarEvent/set", {"update": {a.id: task_fields(a)}})
    if done.get("notUpdated"): sys.exit(f"not changed: {done['notUpdated']}")
    print("changed")

# ---- Drive (SFTPGo) ----
def drive(path, query=None, body=None, kind=None, method=None, raw=False):
    url = f"{E['KONBI_DRIVE_URL']}/api/v2/user/{path}" + ("?" + urllib.parse.urlencode(query) if query else "")
    return call(url, {"X-SFTPGO-API-KEY": E["KONBI_DRIVE_KEY"], **({"Content-Type": kind} if kind else {})}, body, method, raw)

def drive_ls(a): show([{k: f.get(k) for k in ("name", "size", "last_modified", "mode")} | {"folder": bool(f.get("mode", 0) & 0x80000000)} for f in drive("dirs", {"path": a.path})])
def drive_get(a): save(drive("files", {"path": a.path}, raw=True), a.out or os.path.basename(a.path))
def drive_mkdir(a): show(drive("dirs", {"path": a.path, "mkdir_parents": "true"}, b"", method="POST"))

def drive_put(a):
    folder = a.folder.rstrip("/") or "/"
    if any(f["name"] == os.path.basename(a.file) for f in drive("dirs", {"path": folder})):
        sys.exit("a file of that name is there already: choose another name")
    body, kind = multipart({}, "filenames", a.file)
    show(drive("files", {"path": folder}, body, kind, "POST"))

# ---- Photos (Immich) ----
def photos(path, body=None, method=None, raw=False, kind="application/json"):
    return call(f"{E['KONBI_PHOTOS_URL']}/api/{path}", {"x-api-key": E["KONBI_PHOTOS_KEY"], "Content-Type": kind}, body, method, raw)

def photos_albums(a):
    seen = {x["id"]: x for shared in ("false", "true") for x in photos(f"albums?shared={shared}")}
    show([{k: x.get(k) for k in ("id", "albumName", "assetCount", "description")} for x in seen.values()])

def photos_album(a):
    found = photos("search/metadata", json.dumps({"albumIds": [a.id], "size": 200}).encode())
    show([{k: x.get(k) for k in ("id", "originalFileName", "fileCreatedAt", "type")} for x in found["assets"]["items"]])

def photos_get(a): save(photos(f"assets/{a.id}/original", raw=True), a.out)

def photos_upload(a):
    when = dt.datetime.fromtimestamp(os.path.getmtime(a.file), dt.timezone.utc).isoformat()
    body, kind = multipart({"deviceAssetId": f"hermes-{uuid.uuid4().hex}", "deviceId": "hermes", "fileCreatedAt": when, "fileModifiedAt": when}, "assetData", a.file)
    made = photos("assets", body, "POST", kind=kind)
    if a.album: photos(f"albums/{a.album}/assets", json.dumps({"ids": [made["id"]]}).encode(), "PUT")
    show(made)

# ---- Mémos ----
def memos(path, body=None):
    return call(f"{E['KONBI_MEMOS_URL']}/api/{path}", {"Authorization": f"Bearer {E['KONBI_MEMOS_TOKEN']}", "Content-Type": "application/json"}, body)

def memos_list(a):
    found = memos("memos?pageSize=100").get("memos", [])
    show([{k: m.get(k) for k in ("name", "creator", "createTime", "visibility", "content")} for m in found if a.query.lower() in m.get("content", "").lower()])

def memos_add(a): show(memos("memos", json.dumps({"content": a.text, "visibility": a.visibility}).encode()))

def main():
    top = argparse.ArgumentParser(description=__doc__)
    apps = top.add_subparsers(required=True)
    def app(name): return apps.add_parser(name).add_subparsers(required=True)
    def cmd(group, name, run, *args):
        p = group.add_parser(name); p.set_defaults(run=run)
        for flag, options in args: p.add_argument(flag, **options)
    zone = ("--zone", {"default": "Europe/Paris"})
    c = app("calendar")
    cmd(c, "list", calendar_list)
    cmd(c, "events", calendar_events, ("--days", {"type": int, "default": 7}), zone)
    cmd(c, "add", calendar_add, ("title", {}), ("start", {"help": "2026-12-24T18:00:00"}), ("--duration", {"default": "PT1H"}),
        ("--account", {}), ("--calendar", {}), zone)
    cmd(app("contacts"), "search", contacts_search, ("query", {"nargs": "?", "default": ""}))
    k = app("tasks")
    fields = (("--text", {}), ("--due", {"help": "2026-12-24"}), ("--account", {}))
    state = ("--progress", {"choices": ["needs-action", "in-process", "completed", "cancelled"]})
    cmd(k, "list", tasks_list, ("--all", {"action": "store_true", "help": "done ones too"}))
    cmd(k, "add", tasks_add, ("title", {}), ("--list", {"default": "Hermes"}), *fields)
    cmd(k, "update", tasks_update, ("id", {}), ("--title", {}), state, *fields)
    d = app("drive")
    cmd(d, "ls", drive_ls, ("path", {"nargs": "?", "default": "/"}))
    cmd(d, "get", drive_get, ("path", {}), ("out", {"nargs": "?"}))
    cmd(d, "put", drive_put, ("file", {}), ("folder", {"nargs": "?", "default": "/"}))
    cmd(d, "mkdir", drive_mkdir, ("path", {}))
    p = app("photos")
    cmd(p, "albums", photos_albums)
    cmd(p, "album", photos_album, ("id", {}))
    cmd(p, "get", photos_get, ("id", {}), ("out", {}))
    cmd(p, "upload", photos_upload, ("file", {}), ("--album", {}))
    m = app("memos")
    cmd(m, "list", memos_list, ("query", {"nargs": "?", "default": ""}))
    cmd(m, "add", memos_add, ("text", {}), ("--visibility", {"default": "PRIVATE", "choices": ["PRIVATE", "PROTECTED"]}))
    a = top.parse_args()
    a.run(a)

if __name__ == "__main__":
    main()
