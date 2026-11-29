"""Fills Chat with the invented studio of story.py: its people, rooms and conversations,
with past dates, threads, reactions, pictures, pins and notices. Runs inside the
chat-service container (README.md; run.sh). "remove" takes it away again.

The invented people are Chat accounts only: nobody in the directory, no password, no mail,
nothing in the other apps. Chat's own import calls (operator socket) write the past; they
send no notifications.
Usage: python3 chat.py add <assets folder> | remove"""
import base64, contextlib, datetime as dt, hashlib, json, mimetypes, os, re, sys, uuid
sys.path.insert(0, "/app"); sys.path.insert(1, os.path.dirname(os.path.abspath(__file__)))
import accounts as a, chatto
import story

STATE = os.path.join(os.environ.get("STATE_DIR", "/state"), "example-company-chat.json")
try:
    from zoneinfo import ZoneInfo
    ZONE = ZoneInfo(os.environ.get("TZ_NAME", "Europe/Paris"))
except Exception: ZONE = dt.timezone(dt.timedelta(hours=1))


def operator(service, method, body):
    """A call on Chat's operator socket (inside the stack only)."""
    c = chatto._Unix("localhost", timeout=60)
    try:
        c.request("POST", f"/api/connect/chatto.operator.v1.Operator{service}Service/{method}", json.dumps(body),
                  {"Content-Type": "application/json", "Connect-Protocol-Version": "1"})
        r = c.getresponse(); data = chatto.parse(r.read())
    finally: c.close()
    if r.status != 200: raise chatto.Error(f"{service}.{method}: {r.status} {data.get('code')} {data.get('message')}", r.status)
    return data

def api(method, body, token):
    status, data = chatto.api(f"/api/connect/chatto.{method}", body, token)
    if status != 200: raise chatto.Error(f"{method.split('/')[-1]}: {status} {data.get('message')}", status)
    return data

def once(*parts):
    """The key (a UUID) under which Chat does a thing once."""
    return str(uuid.uuid5(uuid.NAMESPACE_URL, "konbi:example-company/" + "/".join(map(str, parts))))

def working_day(day, base):
    """`day` working days from `base` (negative: before it)."""
    d, step = base, 1 if day > 0 else -1
    for _ in range(abs(day)):
        d += dt.timedelta(days=step)
        while d.weekday() >= 5: d += dt.timedelta(days=step)
    return d

def latest_day(now):
    """The last working day that is over: today from 18:00, else the one before."""
    d = now.date()
    if d.weekday() >= 5 or now.hour < 18: d = working_day(-1, d)
    return d

def moment(base, day, at, minutes=0):
    h, m = map(int, at.split(":"))
    local = dt.datetime.combine(working_day(day, base), dt.time(h, m), ZONE) + dt.timedelta(minutes=minutes)
    return local.astimezone(dt.timezone.utc).strftime("%Y-%m-%dT%H:%M:%SZ")

def worded(text, base):
    """A text with its {wd+N} written as that working day's name, counted from `base`."""
    return re.sub(r"\{wd([+-]\d+)\}", lambda x: working_day(int(x[1]), base).strftime("%A"), text)

def reactions_of(spec):
    """"+1:bob,ines; tada:tom" -> [(emoji, person)]."""
    return [(emoji.strip(), who.strip()) for part in (spec or "").split(";") if part.strip() for emoji, people in [part.split(":", 1)] for who in people.split(",")]

def keep(made):
    fd = os.open(STATE + ".tmp", os.O_WRONLY | os.O_CREAT | os.O_TRUNC, 0o600)
    with os.fdopen(fd, "w") as f: json.dump(made, f)
    os.replace(STATE + ".tmp", STATE)

@contextlib.contextmanager
def inside(room, token):
    """The service in the room for as long as it takes: only members pin, post notices, delete."""
    there = api("api.v1.RoomDirectoryService/GetRoom", {"roomId": room}, token)["room"]
    if there["room"].get("universal") or (there.get("viewerState") or {}).get("isMember"): yield; return
    api("api.v1.RoomService/JoinRoom", {"roomId": room}, token)
    try: yield
    finally: api("api.v1.RoomService/LeaveRoom", {"roomId": room}, token)

def notice_of(room, token):
    return api("api.v1.RoomService/GetNotice", {"roomId": room}, token).get("notice") or {}

def upload(room, author, path):
    with open(path, "rb") as f: raw = f.read()
    started = operator("Asset", "CreateUpload", {"roomId": room, "authorId": author, "filename": os.path.basename(path), "historical": True,
        "contentType": mimetypes.guess_type(path)[0] or "application/octet-stream", "size": str(len(raw)), "sha256": hashlib.sha256(raw).hexdigest()})["upload"]
    size = int(started.get("maxChunkSize") or 256 * 1024)
    for at in range(0, len(raw), size):
        chunk = raw[at:at + size]
        operator("Asset", "UploadChunk", {"uploadId": started["uploadId"], "offset": str(at), "content": base64.b64encode(chunk).decode(), "chunkSha256": hashlib.sha256(chunk).hexdigest()})
    return operator("Asset", "CompleteUpload", {"uploadId": started["uploadId"]})["assetId"]

def rooms_by_name():
    found, offset = {}, 0
    while True:
        d = operator("Room", "ListRooms", {"page": {"offset": offset, "limit": 100}})
        got = d.get("rooms") or []
        found.update({r["name"].lower(): r for r in got if not r.get("archived")})
        offset += len(got)
        if not got or not (d.get("page") or {}).get("hasMore"): return found

def add(assets):
    if os.path.exists(STATE): sys.exit("The studio is already there: run \"remove\" first.")
    run = uuid.uuid4().hex[:10]                       # operation keys: one set per filling
    base = latest_day(dt.datetime.now(ZONE))
    start = moment(base, -10, "08:00")
    token = a._service_token()
    missing = [u for u in story.ACCOUNTS if not a.record(u)]
    if missing: sys.exit(f"No Chat account for: {', '.join(missing)}. Is the Chat service running?")
    made = {"run": run, "people": {}, "rooms": {}, "groups": [], "messages": [], "pins": [], "notices": []}
    keep(made)
    ids = {u: a.record(u)["id"] for u in story.ACCOUNTS + story.LISTENERS if a.record(u)}
    for key, (login, name, *_) in story.PEOPLE.items():
        user = operator("User", "ImportUser", {"operationKey": once(run, "user", key), "login": login, "displayName": name})["member"]["user"]
        ids[key] = made["people"][key] = user["id"]; keep(made)
        with open(os.path.join(assets, f"avatar-{key}.png"), "rb") as f:
            operator("User", "ImportUserAvatar", {"operationKey": once(run, "avatar", key), "userId": user["id"], "image": base64.b64encode(f.read()).decode()})

    existing = rooms_by_name()
    groups = {g["name"]: g["id"] for g in api("admin.v1.AdminRoomLayoutService/ListRoomGroups", {}, token).get("groups", [])}
    for name, group, description in story.ROOMS:
        if name in existing:
            room, everyone = existing[name]["id"], bool(existing[name].get("universal"))
        else:
            everyone = False
            if group and group not in groups:
                groups[group] = api("admin.v1.AdminRoomLayoutService/CreateRoomGroup", {"name": group}, token)["group"]["id"]
                made["groups"].append(groups[group]); keep(made)
            body = {"name": name, "description": description, "operationKey": once(run, "room", name)}
            if group: body["groupId"] = groups[group]
            room = operator("Room", "CreateRoom", body)["room"]["id"]
            made["rooms"][name] = room; keep(made)
            # no "joined" and "left" lines: the room reads as a conversation
            api("api.v1.RoomService/UpdateRoom", {"roomId": room, "showMembershipEvents": False, "updateMask": "showMembershipEvents"}, token)
        ids[f"room:{name}"] = room
        if everyone: continue                         # a room all accounts are in by themselves
        for key in [*story.PEOPLE, *story.ACCOUNTS, *story.LISTENERS]:
            if key not in ids: continue
            try:                                      # dated like the rest, so no "joined today"
                operator("Room", "ImportRoomEvent", {"roomId": room, "operationKey": once(run, "join", name, key), "occurredAt": start, "actorId": ids[key], "joinedUserId": ids[key]})
            except chatto.Error as e:
                if "already" not in str(e): raise

    timeline = sorted(((moment(base, x["day"], x["at"]), room, n, x) for room, messages in story.CHAT.items() for n, x in enumerate(messages)), key=lambda e: e[:3])
    sent, pins = {}, []
    for when, name, n, x in timeline:
        room, author = ids[f"room:{name}"], ids[x["who"]]
        body = {"roomId": room, "authorId": author, "createdAt": when, "body": worded(x["text"], working_day(x["day"], base)), "operationKey": once(run, name, n)}
        if x.get("files"): body["attachmentAssetIds"] = [upload(room, author, os.path.join(assets, f)) for f in x["files"]]
        if x.get("thread"): body["threadRootEventId"] = sent[name, x["thread"]]
        if x.get("reply"): body["inReplyTo"] = sent[name, x["reply"]]
        if x.get("edited"): body["editedAt"] = moment(base, x["day"], x["at"], x["edited"])
        if x.get("preview"):
            link = re.search(r"https://\S+", x["text"]).group()
            body.update(previewUrl=link, previewTitle=x["preview"][0], previewDescription=x["preview"][1], previewType="website")
        reactions = [{"operationKey": once(run, name, n, "reaction", i), "occurredAt": moment(base, x["day"], x["at"], 2 + i), "actorId": ids[who],
                      "change": {"userId": ids[who], "emoji": emoji, "present": True}} for i, (emoji, who) in enumerate(reactions_of(x.get("react"))) if who in ids]
        event = operator("Message", "ImportMessage", body)["messageId"]
        made["messages"].append([room, event]); keep(made)
        if reactions:
            operator("Message", "ImportReactionChanges", {"roomId": room, "operations": [{"messageId": event, **r} for r in reactions]})
        if x.get("key"): sent[name, x["key"]] = event
        if x.get("pin"): pins.append((name, event))
    for name in sorted({n for n, _ in pins} | set(story.NOTICES)):
        room = ids[f"room:{name}"]
        with inside(room, token):
            for event in [e for n, e in pins if n == name]:
                api("api.v1.RoomService/CreatePinnedMessage", {"roomId": room, "messageEventId": event}, token)
                made["pins"].append([name, room, event]); keep(made)
            if name in story.NOTICES:
                before = notice_of(room, token)
                if before.get("body"): print(f"Chat: #{name} has a notice already, kept"); continue
                api("api.v1.RoomService/PublishNotice", {"roomId": room, "body": story.NOTICES[name], "expectedVersion": before.get("version", "")}, token)
                made["notices"].append([name, room]); keep(made)
    print(f"Chat: {len(story.PEOPLE)} invented people, {len(made['rooms'])} new rooms, {len(timeline)} messages up to {base}")

def remove():
    try:
        with open(STATE) as f: made = json.load(f)
    except OSError: sys.exit("Nothing to remove.")
    token = a._service_token()
    def attempt(what, do):
        try: do()
        except chatto.Error as e: print(f"Chat: {what} stays ({e})")
    touched = {}                                      # room id -> its name
    for name, room, *_ in made["pins"] + made["notices"]: touched[room] = f"#{name}"
    for room, _ in made["messages"]: touched.setdefault(room, "a room")
    for room, name in touched.items():
        def clean(room=room):
            with inside(room, token):
                for _, r, event in made["pins"]:
                    if r == room: attempt("a pin", lambda: api("api.v1.RoomService/DeletePinnedMessage", {"roomId": room, "messageEventId": event}, token))
                for _, r in made["notices"]:
                    if r == room: attempt("a notice", lambda: api("api.v1.RoomService/ClearNotice", {"roomId": room, "expectedVersion": notice_of(room, token).get("version", "")}, token))
                for r, event in reversed(made["messages"]):
                    if r == room: attempt("a message", lambda: api("api.v1.MessageService/DeleteMessage", {"roomId": room, "eventId": event}, token))
        attempt(f"what was added to {name}", clean)
    for key, user in made["people"].items():
        attempt(key, lambda: operator("User", "DeleteUser", {"userId": user}))
    # Chat can't delete rooms: they are renamed, freeing the name, and archived.
    for name, room in made["rooms"].items():
        attempt(f"the name of #{name}", lambda: api("api.v1.RoomService/UpdateRoom", {"roomId": room, "name": f"removed-{uuid.uuid4().hex[:12]}", "updateMask": "name"}, token))
        attempt(f"#{name}", lambda: api("api.v1.RoomService/ArchiveRoom", {"roomId": room}, token))
    os.remove(STATE)
    print("Chat: removed")

if __name__ == "__main__":
    if sys.argv[1:2] == ["add"] and len(sys.argv) == 3: add(sys.argv[2])
    elif sys.argv[1:] == ["remove"]: remove()
    else: sys.exit(__doc__)
