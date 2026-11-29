"""Makes, or removes, the example project of story.py in every app but Chat (chat.py).
Runs inside the sftpgo-hooks container, which holds the services' own access: the Projects
service, Drive and Photos keys made for the run, mail, calendars and contacts through the
mail sorter's right to act for people, Tasks sessions. Nothing is sent by mail.
What was made is written down in STATE_DIR/example-project.json; "remove" takes exactly
that away.
Usage: python3 seed.py add <assets folder> | remove"""
import base64, datetime as dt, json, mimetypes, os, sys, time, urllib.parse, urllib.request, uuid
from email.message import EmailMessage
from email.utils import format_datetime, formataddr
from zoneinfo import ZoneInfo
sys.path.insert(0, "/app")
import caldav_tokens as ct, connect, group_albums as ga, hooks, immich_connect as ic, mail_access as ma, projects as pr, vikunja_connect as vc
import story

STATE = os.path.join(os.environ.get("STATE_DIR", "/state"), "example-project.json")
JMAP = "http://stalwart:8080"
ZONE = ZoneInfo("Europe/Paris")
KEY_NAME = "konbi example"
USING = {"mail": "urn:ietf:params:jmap:mail", "calendars": "urn:ietf:params:jmap:calendars", "contacts": "urn:ietf:params:jmap:contacts"}
made = {}

def keep():
    with open(STATE + ".tmp", "w") as f: json.dump(made, f, indent=1)
    os.replace(STATE + ".tmp", STATE)

def request(url, method="GET", data=None, headers={}):
    with urllib.request.urlopen(urllib.request.Request(url, data=data, method=method, headers=headers), timeout=60) as r:
        raw = r.read(); return json.loads(raw) if raw else None

# ── JMAP ────────────────────────────────────────────────────────────
class Jmap:
    def __init__(self, uid):
        self.auth = {"Authorization": "Basic " + base64.b64encode(f"{uid}%{ma.USER}:{ma.PASSWORD}".encode()).decode()}
        self.accounts = request(JMAP + "/jmap/session", headers=self.auth)["primaryAccounts"]

    def account(self, kind): return self.accounts[USING[kind]]

    def call(self, kind, method, **args):
        body = {"using": ["urn:ietf:params:jmap:core", USING[kind]], "methodCalls": [[method, {"accountId": self.account(kind), **args}, "0"]]}
        name, out, _ = request(JMAP + "/jmap/", "POST", json.dumps(body).encode(), {**self.auth, "Content-Type": "application/json"})["methodResponses"][0]
        refused = out.get("notCreated") or out.get("notDestroyed")
        if name == "error" or (refused and out.get("notCreated")): raise RuntimeError(f"{method}: {json.dumps(refused or out)[:400]}")
        return out

    def create(self, kind, type_, item, method="set", **more):
        key = "emails" if method == "import" else "create"
        out = self.call(kind, f"{type_}/{method}", **{key: {"new": item}}, **more)
        return out["created"]["new"]["id"]

    def upload(self, raw):
        url = f"{JMAP}/jmap/upload/{self.account('mail')}/"
        return request(url, "POST", raw, {**self.auth, "Content-Type": "message/rfc822"})["blobId"]

# ── Mail ────────────────────────────────────────────────────────────
def moment(mail):
    if mail["at"] == "now": return dt.datetime.now(ZONE) - dt.timedelta(minutes=2)
    hour, minute = map(int, mail["at"].split(":"))
    day = dt.date.today() + dt.timedelta(days=mail["day"])
    return min(dt.datetime.combine(day, dt.time(hour, minute), ZONE), dt.datetime.now(ZONE) - dt.timedelta(minutes=5))

def message(mail, by_key, assets, stamp):
    m = EmailMessage()
    address = lambda who: formataddr(story.PEOPLE[who][:2])
    m["From"] = address(mail["frm"]); m["To"] = ", ".join(map(address, mail["to"]))
    if mail.get("cc"): m["Cc"] = ", ".join(map(address, mail["cc"]))
    chain = []
    parent = by_key.get(mail.get("reply"))
    while parent: chain.insert(0, parent); parent = by_key.get(parent.get("reply"))
    m["Subject"] = "Re: " + story.say(chain[0]["subject"]) if chain else story.say(mail["subject"])
    ident = lambda key: f"<{key}.{stamp}@{story.MARK}>"
    m["Message-ID"] = ident(mail["key"])
    if chain: m["In-Reply-To"] = ident(chain[-1]["key"]); m["References"] = " ".join(ident(c["key"]) for c in chain)
    m["Date"] = format_datetime(moment(mail))
    m.set_content(story.say(mail["text"]))
    for name in mail.get("files", []):
        main, sub = (mimetypes.guess_type(name)[0] or "application/octet-stream").split("/")
        with open(os.path.join(assets, name), "rb") as f: m.add_attachment(f.read(), maintype=main, subtype=sub, filename=name)
    return m

def add_mail(jmap, tag, assets, stamp):
    """{(email key, person): id} of each team member's copy."""
    by_key = {m["key"]: m for m in story.EMAILS}; copies = {}
    boxes = {u: {b.get("role"): b["id"] for b in jmap[u].call("mail", "Mailbox/get")["list"]} for u in story.TEAM}
    for mail in story.EMAILS:
        raw = message(mail, by_key, assets, stamp).as_bytes()
        for u in story.TEAM:
            mine = u == mail["frm"]
            if not mine and u not in mail["to"] + mail.get("cc", []): continue
            keywords = {}
            if mine or not mail.get("unread"): keywords["$seen"] = True
            if mail.get("link", True): keywords.update({tag: True, "$konbi-linked": True})
            # The one for "Find emails" is marked as looked at, so the linker leaves it.
            elif mail["key"] == "roofer": keywords["$konbi-linked"] = True
            ident = jmap[u].create("mail", "Email", {"blobId": jmap[u].upload(raw), "mailboxIds": {boxes[u]["sent" if mine else "inbox"]: True},
                                   "keywords": keywords, "receivedAt": moment(mail).astimezone(dt.timezone.utc).strftime("%Y-%m-%dT%H:%M:%SZ")}, "import")
            copies[(mail["key"], u)] = ident
            made.setdefault("emails", {}).setdefault(u, []).append(ident); keep()
    return copies

# ── Contacts and calendars ──────────────────────────────────────────
def add_contacts(p, jmap):
    outside = [(name, address, role) for name, address, role in story.PEOPLE.values() if role]
    pr.set_contacts(p, [{"name": n, "email": a, "role": r} for n, a, r in outside])
    books = jmap[story.LEAD].call("contacts", "AddressBook/get")["list"]
    book = next((b for b in books if b.get("isDefault")), books[0])["id"]
    for name, address, role in outside:
        ident = jmap[story.LEAD].create("contacts", "ContactCard", {"@type": "Card", "version": "1.0", "uid": f"urn:uuid:{uuid.uuid4()}",
            "addressBookIds": {book: True}, "name": {"full": name}, "emails": {"work": {"address": address}}, "titles": {"t": {"name": role}}})
        made.setdefault("contacts", {}).setdefault(story.LEAD, []).append(ident); keep()

def add_events(tag, jmap, stamp):
    calendars = {}
    for u in story.TEAM:
        found = jmap[u].call("calendars", "Calendar/get")["list"]
        calendars[u] = next((c for c in found if c.get("isDefault")), found[0])["id"]
    for key, _, title, day, at, minutes, place, who, notes in story.EVENTS:
        for u in who:
            event = {"@type": "Event", "uid": f"{key}.{stamp}@{story.MARK}", "calendarIds": {calendars[u]: True}, "title": title, "keywords": {tag: True}}
            if at: event.update(start=f"{story.date(day)}T{at}:00", timeZone=str(ZONE), duration=f"PT{minutes}M")
            else: event.update(start=f"{story.date(day)}T00:00:00", showWithoutTime=True, duration="P1D")
            if place: event["locations"] = {"1": {"@type": "Location", "name": place}}
            if notes: event["description"] = notes
            ident = jmap[u].create("calendars", "CalendarEvent", event, sendSchedulingMessages=False)
            made.setdefault("events", {}).setdefault(u, []).append(ident); keep()

# ── Tasks ───────────────────────────────────────────────────────────
def tasks_call(method, path, who, body=None):
    status, out = vc.vk(method, path, body, token=ct._jwt(who))
    if status not in (200, 201): raise RuntimeError(f"tasks {method} {path}: {status} {out}")
    return out

def add_tasks(p, copies):
    emails = {m["key"]: m for m in story.EMAILS}
    people = {u: tasks_call("GET", "/user", u)["id"] for u in story.TEAM}
    esc = lambda s: s.replace("&", "&amp;").replace("<", "&lt;").replace(">", "&gt;").replace('"', "&quot;")
    for key, mail_key, title, maker, assignee, due, priority, done, comments in story.TASKS:
        mail = emails[mail_key]; name, address, _ = story.PEOPLE[mail["frm"]]
        parent = mail
        while parent.get("reply"): parent = emails[parent["reply"]]
        subject = ("Re: " if parent is not mail else "") + story.say(parent["subject"])
        # As Tasks writes a task made from an email: the link to the maker's copy, then the text.
        notes = (f'<p>✉ <a href="#konbi-email=/{urllib.parse.quote(copies[(mail_key, maker)], safe="")}">Email</a>: '
                 f'{esc(f"{name} <{address}>")} · {esc(subject)}</p><blockquote>{"<br>".join(map(esc, story.say(mail["text"]).split(chr(10))))}</blockquote>')
        due_at = dt.datetime.combine(story.date(due), dt.time(17, 0), ZONE).isoformat()
        task = tasks_call("PUT", f"/projects/{p['tasks']}/tasks", maker, {"title": title, "description": notes, "due_date": due_at, "priority": priority})
        tasks_call("PUT", f"/tasks/{task['id']}/assignees", maker, {"user_id": people[assignee]})
        for who, text in comments: tasks_call("PUT", f"/tasks/{task['id']}/comments", who, {"comment": f"<p>{esc(text)}</p>"})
        if done: tasks_call("POST", f"/tasks/{task['id']}", assignee, {**tasks_call("GET", f"/tasks/{task['id']}", assignee), "done": True})

# ── Drive ───────────────────────────────────────────────────────────
class Files:
    """Drive as one person, with a key that lives for the run."""
    def __init__(self, uid):
        self.uid = uid; self.key = connect.issue_key(uid, hooks.lookup(uid)[1], name=KEY_NAME)
    def send(self, method, route, data=None, **query):
        url = f"{connect.SFTPGO}/api/v2/user/{route}?" + urllib.parse.urlencode(query)
        return request(url, method, data, {"X-SFTPGO-API-KEY": self.key, "Content-Type": "application/octet-stream"})
    def empty(self, folder):
        """Removes what is in a folder, not the folder."""
        for item in self.send("GET", "dirs", path=folder) or []:
            full = f"{folder}/{item['name']}"
            if pr.is_dir(item): self.empty(full); self.send("DELETE", "dirs", path=full)
            else: self.send("DELETE", "files", path=full)
    def close(self):
        for k in connect.sftpgo("GET", "/api/v2/apikeys?limit=500")[1] or []:
            if k.get("user") == self.uid and k.get("name") == KEY_NAME: connect.sftpgo("DELETE", f"/api/v2/apikeys/{k['id']}")

def add_files(p, assets):
    hooks.sync_folders(set(story.TEAM))
    folder = pr.folder_view(story.LEAD, p)["path"]
    if not folder: raise RuntimeError("the project's folder isn't there")
    made["folder"] = folder; keep()
    drive = Files(story.LEAD)
    try:
        for path, asset in story.FILES.items():
            with open(os.path.join(assets, asset), "rb") as f:
                drive.send("POST", "files/upload", f.read(), path=f"{folder}/{path}", mkdir_parents="true")
    finally: drive.close()

# ── Photos ──────────────────────────────────────────────────────────
def photos_key():
    return ic.ImmichBackend().issue(story.LEAD, hooks.lookup(story.LEAD), name=KEY_NAME,
                                    permissions=["asset.upload", "asset.delete", "asset.read", "albumAsset.create", "album.read"])

def upload_photo(key, name, raw, taken):
    edge = uuid.uuid4().hex; parts = []
    for field, value in (("fileCreatedAt", taken), ("fileModifiedAt", taken)):
        parts.append(f'--{edge}\r\nContent-Disposition: form-data; name="{field}"\r\n\r\n{value}\r\n'.encode())
    parts.append(f'--{edge}\r\nContent-Disposition: form-data; name="assetData"; filename="{name}"\r\nContent-Type: image/jpeg\r\n\r\n'.encode() + raw + b"\r\n")
    parts.append(f"--{edge}--\r\n".encode())
    return request(ic.IMMICH + "/assets", "POST", b"".join(parts), {"x-api-key": key, "Content-Type": f"multipart/form-data; boundary={edge}"})

def add_photos(assets):
    key = photos_key()
    ids = []
    for hour, (name, day) in enumerate(story.PHOTOS):
        taken = dt.datetime.combine(story.date(day), dt.time(9 + hour, 0), ZONE).isoformat()
        with open(os.path.join(assets, name), "rb") as f: out = upload_photo(key, name, f.read(), taken)
        if out.get("status") == "duplicate": print(f"photo {name}: already in Photos, left as it was")
        else: made.setdefault("photos", []).append(out["id"]); keep()
        ids.append(out["id"])
    ga.sync_once()                                     # the project's album, now
    album = ga.albums()[story.NAME]["id"]; made["album"] = album; keep()
    status, out = ic.immich("PUT", f"/albums/{album}/assets", {"ids": ids}, key=key)
    if status != 200: raise RuntimeError(f"album: {status} {out}")

# ── Both ways ───────────────────────────────────────────────────────
def add(assets):
    if os.path.exists(STATE): sys.exit("The example is already there (or half made): run \"remove\" first.")
    stamp = int(time.time())
    tag = f"$label:p-{pr.slug(story.NAME)}"
    jmap = {u: Jmap(u) for u in story.TEAM}
    p = pr.create(story.LEAD, story.NAME, story.REF, story.TEAM)
    made.update(group=p["id"], tasks=p["tasks"], slug=p["slug"]); keep()
    add_contacts(p, jmap); print("project and contacts")
    add_files(p, assets); print(f"Drive: {len(story.FILES)} files in {made['folder']}")
    copies = add_mail(jmap, tag, assets, stamp); print(f"mail: {len(story.EMAILS)} emails")
    add_tasks(pr.find(story.LEAD, p["slug"]), copies); print(f"Tasks: {len(story.TASKS)} tasks")
    add_events(tag, jmap, stamp); print(f"calendar: {len(story.EVENTS)} events")
    add_photos(assets); print(f"Photos: {len(story.PHOTOS)} pictures")

def remove():
    try:
        with open(STATE) as f: made.update(json.load(f))
    except OSError: sys.exit("There is no example to remove.")
    jmap = {u: Jmap(u) for u in story.TEAM}
    for kind, type_ in (("emails", "Email"), ("events", "CalendarEvent"), ("contacts", "ContactCard")):
        for u, ids in made.get(kind, {}).items():
            jmap[u].call({"emails": "mail", "events": "calendars", "contacts": "contacts"}[kind], f"{type_}/set", destroy=ids)
    if made.get("photos"): ic.immich("DELETE", "/assets", {"ids": made["photos"], "force": True}, key=photos_key())
    if made.get("album"): ic.immich("DELETE", f"/albums/{made['album']}", key=ga.service_key())
    if made.get("folder"):
        drive = Files(story.LEAD)
        try: drive.empty(made["folder"])
        except urllib.error.HTTPError as e: print(f"Drive: folder not emptied ({e.code})")
        finally: drive.close()
    if made.get("tasks"): vc.vk("DELETE", f"/projects/{made['tasks']}", token=vc.service_jwt(vc.load()))
    if made.get("group"):
        # Only the group this script made: the same number and the same name.
        name = next((g["displayName"] for g in pr.gql("{ groups { id displayName } }")["groups"] if g["id"] == made["group"]), None)
        if name == story.NAME: pr.gql("mutation($g: Int!) { deleteGroup(groupId: $g) { ok } }", g=made["group"])
        hooks.sync_folders(set(story.TEAM))
    os.remove(STATE)
    print("removed")

if __name__ == "__main__":
    if sys.argv[1:2] == ["add"] and len(sys.argv) == 3: add(sys.argv[2])
    elif sys.argv[1:] == ["remove"]: remove()
    else: sys.exit(__doc__)
