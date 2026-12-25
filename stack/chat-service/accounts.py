"""Chat (Chatto) accounts, tokens, live-update tickets and leaving (bulwark-chatto SPEC 5, 6.3).

Everyone with Chat in the directory gets a Chatto account, made in advance through the
operator socket; leaving deactivates it. Passwords are random, set once (changing one ends
the person's sessions) and kept in STATE_DIR/chat.json (0600). Bulwark's plugin proxy gets
access tokens, so the browser never sees one.

An account belongs to a directory entry, not to a username: when a username is given to
someone else, the earlier account is renamed, unlinked and left deactivated.

Locks: one per person, held while Chatto is asked about them, so a slow answer delays that
person only. The state file has its own, held just to read or write it.
"""
import contextlib, fcntl, hashlib, json, os, re, secrets, threading, time
import chatto, directory
from chatto import Error

STATE = os.path.join(os.environ.get("STATE_DIR", "/state"), "chat.json")
SUBJECTS = os.environ.get("CHAT_SUBJECTS_DIR", "/run/chat-subjects")
PROVIDER = os.environ.get("CHAT_OIDC_PROVIDER", "")      # Authelia's id in Chatto; "" = no linking
SERVICE = "konbi-service"                                # Chatto-only account that deactivates people
SERVICE_PERSON = directory.Person(SERVICE, f"{SERVICE}@konbi.local", "konbi service", SERVICE, False, True)
TICKET_SECONDS = 30
MAX_TICKETS = 20                                         # unused tickets a person may hold
EARLY = 60                                               # a token is renewed this long before it expires
LIVE = 600                                               # a live connection starts with at least this much left

def log(text): print(text, flush=True)

def _hash(value): return hashlib.sha256(value.encode()).hexdigest()

# ---- locks ----
_people = {}
_people_guard = threading.Lock()

def locked(uid):
    """The person's lock. Whoever holds it may take the service account's, never another's."""
    with _people_guard: return _people.setdefault(uid, threading.RLock())

# ---- state ----
_state_lock = threading.Lock()

def _load():
    try:
        with open(STATE) as f: state = json.load(f)
    except FileNotFoundError: state = {}                  # any other trouble: stop, don't start over
    state.setdefault("people", {}); state.setdefault("keys", {}); state.setdefault("retired", [])
    return state

def _save(state):
    tmp = STATE + ".tmp"
    with open(os.open(tmp, os.O_WRONLY | os.O_CREAT | os.O_TRUNC, 0o600), "w") as f: json.dump(state, f)
    os.replace(tmp, STATE)

def read():
    with _state_lock: return _load()

@contextlib.contextmanager
def change():
    """Read, change and write the state; safe beside another process (the checks)."""
    with _state_lock, open(os.open(STATE + ".lock", os.O_WRONLY | os.O_CREAT, 0o600), "w") as lock:
        fcntl.flock(lock, fcntl.LOCK_EX)
        state = _load(); yield state; _save(state)

def record(uid): return read()["people"].get(uid)

def put(uid, rec):
    with change() as state: state["people"][uid] = rec

# ---- accounts ----
def _create(p, password):
    body = {"login": p.uid, "displayName": p.name[:80], "password": password}
    try: return chatto.operator("CreateUser", {**body, "verifiedEmail": p.mail})["member"]["user"]
    except Error as e:
        if e.code != "already_exists" or "email" not in str(e): raise
    # The address stays with an earlier account (a retired one), which Chatto can't take it
    # from. Nothing here needs it: people sign in by identifier or by the service.
    log(f"chat account {p.uid}: created without an address, another account holds it")
    return chatto.operator("CreateUser", body)["member"]["user"]

# ---- usernames ----
# An account's username is its person's: the service signs in and finds accounts by it.
# Chatto refuses a person's own change once their Authelia sign-in is linked (compose.yaml);
# what happens before that, or by an admin, is undone here.
def _owner(user_id):
    """Whose account this is, by the records."""
    return next((uid for uid, rec in read()["people"].items() if rec["id"] == user_id), None)

def _rename(user_id, login):
    chatto.operator("UpdateUser", {"userId": user_id, "login": login})
    chatto.operator("ClearUsernameCooldown", {"userId": user_id})

def _holder(uid, own_id=None):
    """The account that may be this person's by its username. Someone else's account that
    took the name gives it up (its owner gets their own back at their next sync)."""
    user = chatto.find_user(uid)
    if not user or user["id"] == own_id: return user
    owner = _owner(user["id"])
    if not owner or owner == uid: return user
    _rename(user["id"], f"{owner[:40].rstrip('.')}-back-{secrets.token_hex(4)}")
    log(f"chat account {owner}: had taken the username {uid}; renamed")
    return None

def keep_login(uid, rec):
    """Gives the person's account its username back. False when the account is gone.
    Call with their lock."""
    user = chatto.get_user(rec["id"])
    if not user: return False
    if user["login"].lower() == uid.lower(): return True
    other = _holder(uid, rec["id"])
    if other and other["id"] != rec["id"]:                # an account nobody has a record of
        _rename(other["id"], f"{uid[:40].rstrip('.')}-other-{secrets.token_hex(4)}")
    _rename(rec["id"], uid)
    log(f"chat account {uid}: username restored")
    return True

def _take_or_create(p):
    """A record for the person: a new account, or the one of this username that no record
    knows (the state was lost), with a new password."""
    password = secrets.token_urlsafe(30)
    user = _holder(p.uid)
    taken = bool(user)
    if taken: chatto.operator("SetUserPassword", {"userId": user["id"], "password": password})
    else: user = _create(p, password)
    # Of a taken account, nothing is known: ensure() enables it and the sync sets its role.
    rec = {"id": user["id"], "who": p.who, "password": password, "name": user.get("displayName", ""),
           "admin": None if taken else False, "active": not taken}
    put(p.uid, rec); log(f"chat account {p.uid}: {'taken over' if taken else 'created'}")
    return rec

def ensure(p):
    """The person's account, created or enabled as needed. Call with their lock."""
    rec = record(p.uid)
    if rec and rec.get("who") and p.who and rec["who"] != p.who:
        retire(p.uid, rec); rec = None
    if not rec: rec = _take_or_create(p)
    elif not rec.get("who") and p.who: rec["who"] = p.who; put(p.uid, rec)
    if not rec.get("active", True): set_active(p.uid, rec, True)
    return rec

def forget(uid):
    with change() as state:
        state["people"].pop(uid, None)
        state["keys"] = {k: v for k, v in state["keys"].items() if v != uid}
        state.get("meetings", {}).pop(uid, None)
    drop_tickets(uid)

def retire(uid, rec):
    """The username now belongs to someone else: the earlier account is deactivated, loses
    its Authelia sign-in and gives up the username. Safe to run again after a failure."""
    current = chatto.get_user(rec["id"])
    if not current: return forget(uid)                    # deleted in Chatto: nothing to keep closed
    set_active(uid, rec, False)
    for identity in chatto.operator("ListUserExternalIdentities", {"userId": rec["id"]}).get("identities") or []:
        chatto.operator("UnlinkUserExternalIdentity", {"userId": rec["id"], "subjectHash": identity["subjectHash"]})
    if current["login"].lower() == uid.lower(): _rename(rec["id"], f"{uid[:50].rstrip('.')}-left-{secrets.token_hex(4)}")
    with change() as state:
        state["people"].pop(uid, None)
        state.get("meetings", {}).pop(uid, None)
        state["retired"].append({"uid": uid, "id": rec["id"], "at": int(time.time())})
    log(f"chat account {uid}: the username is someone else's now; the earlier account is retired")

def _reset(uid, rec):
    """A new password for the account; drops the record when the account is gone."""
    # By its id first: a renamed account is still theirs.
    user = {"id": rec["id"]} if keep_login(uid, rec) else _holder(uid)
    if not user:
        forget(uid)
        raise Error("account is gone, made again at the next request")
    if rec["id"] != user["id"]: rec.pop("subject", None)  # another account now: link it again
    rec.update(id=user["id"], password=secrets.token_urlsafe(30))
    chatto.operator("SetUserPassword", {"userId": user["id"], "password": rec["password"]})
    put(uid, rec); log(f"chat account {uid}: password set again")

def set_name(uid, rec, name):
    if rec.get("name") == name[:80]: return
    chatto.operator("UpdateUser", {"userId": rec["id"], "displayName": name[:80]})
    rec["name"] = name[:80]; put(uid, rec)

def set_admin(uid, rec, admin):
    if rec.get("admin") == admin: return
    chatto.operator("AssignRole" if admin else "RevokeRole", {"userId": rec["id"], "roleName": "admin"})
    rec["admin"] = admin; put(uid, rec); log(f"chat account {uid}: admin {'on' if admin else 'off'}")

# ---- tokens ----
def _keep(uid, rec, token, refresh, seconds):
    rec.update(token=token, refresh=refresh, expires=int(time.time()) + int(seconds)); put(uid, rec)
    return token

def access_token(uid, rec, left=EARLY):
    """A token Chatto accepts now: the kept one, a renewed one, or a new sign-in.
    Call with the person's lock."""
    if rec.get("token") and rec.get("expires", 0) - time.time() > left:
        status, _ = chatto.api("/api/connect/chatto.api.v1.ViewerService/GetViewer", {}, rec["token"])
        if status == 200: return rec["token"]
        if status != 401: raise Error(f"viewer: {status}")
    if rec.get("refresh"):
        status, d = chatto.api("/oauth/token", {"grant_type": "refresh_token", "refresh_token": rec["refresh"]})
        if status == 200: return _keep(uid, rec, d["access_token"], d["refresh_token"], d["expires_in"])
    status, d = chatto.api("/auth/login", {"login": uid, "password": rec["password"]})
    if status == 401:
        # Changed from outside (an admin can in Chatto), or the account was made anew.
        _reset(uid, rec)
        status, d = chatto.api("/auth/login", {"login": uid, "password": rec["password"]})
    if status != 200: raise Error(f"sign-in: {status}")
    return _keep(uid, rec, d["token"], d["refreshToken"], d["expiresIn"])

# ---- leaving and coming back ----
def _service_token():
    with locked(SERVICE):
        rec = record(SERVICE) or _take_or_create(SERVICE_PERSON)
        rec["active"] = True                              # nothing deactivates it
        set_admin(SERVICE, rec, True)
        token = access_token(SERVICE, rec)
        # Chatto keeps the admin role's permissions off until asked, for 15 minutes.
        status, d = chatto.api("/api/connect/chatto.api.v1.ViewerService/ActivatePrivilegedMode", {}, token)
        if status != 200: raise Error(f"privileged mode: {status} {d.get('message')}")
        return token

def set_active(uid, rec, active):
    """Call with the person's lock."""
    if rec.get("active", True) == active: return
    status, d = chatto.api("/api/connect/chatto.admin.v1.AdminUserService/SetUserDeactivated",
                           {"userId": rec["id"], "deactivated": not active}, _service_token())
    if status != 200: raise Error(f"deactivation: {status} {d.get('message')}")
    rec["active"] = active
    if not active:
        for key in ("token", "refresh", "expires"): rec.pop(key, None)
    with change() as state:
        state["people"][uid] = rec
        if not active:
            state["keys"] = {k: v for k, v in state["keys"].items() if v != uid}
            state["tagkeys"] = {k: v for k, v in state.get("tagkeys", {}).items() if v != uid}
    if not active: drop_tickets(uid)
    log(f"chat account {uid}: {'enabled' if active else 'deactivated'}")

# ---- Authelia sign-in ----
def parse_subjects(text):
    """{username: identifier} from `authelia storage user identifiers export`: the public
    OpenID identifiers (no sector), which is the "sub" Chatto receives."""
    entries = [{}]
    for line in text.splitlines():
        line = line.strip()
        if line.startswith("- "): entries.append({}); line = line[2:]
        key, colon, value = line.partition(":")
        if colon: entries[-1][key] = value.strip().strip("\"'")
    return {e["username"]: e["identifier"] for e in entries
            if e.get("service") == "openid" and e.get("sector_id") == "" and e.get("username") and e.get("identifier")}

def share_members(uids):
    """The list chat-subjects makes identifiers for."""
    path = os.path.join(SUBJECTS, "members")
    with open(path + ".tmp", "w") as f: f.write(",".join(sorted(u for u in uids if re.fullmatch(r"[A-Za-z0-9._@-]+", u))))
    os.chmod(path + ".tmp", 0o644); os.replace(path + ".tmp", path)

def subjects():
    try:
        with open(os.path.join(SUBJECTS, "identifiers.yml")) as f: return parse_subjects(f.read())
    except FileNotFoundError: return {}                   # not exported yet

def link(uid, rec, subject):
    """Lets the person's Authelia sign-in open their account. Chatto never moves an identity
    that belongs to another account."""
    if not subject or rec.get("subject") == subject: return
    chatto.operator("LinkUserExternalIdentity", {"userId": rec["id"], "providerId": PROVIDER, "subject": subject})
    rec["subject"] = subject; put(uid, rec); log(f"chat account {uid}: linked to Authelia")

# ---- what Bulwark's plugin proxy asks for ----
def _member(uid):
    p = directory.lookup(uid) if uid != SERVICE else None
    if not p or not p.member: raise Error("no access", 403)
    return p

def issue_api(uid):
    """An access token of the person."""
    with locked(uid):
        rec = ensure(_member(uid))                        # looked up under the lock: not after leaving
        return access_token(uid, rec)

def issue_tickets_key(uid):
    """A key for /ticket; only the newest one of a person works."""
    with locked(uid):
        ensure(_member(uid))
        key = secrets.token_urlsafe(32)
        with change() as state:
            state["keys"] = {k: v for k, v in state["keys"].items() if v != uid}
            state["keys"][_hash(key)] = uid
        return key

def issue_tag_key(uid):
    """A key for /tagged (the Tags app); only the newest one of a person works."""
    with locked(uid):
        ensure(_member(uid))
        key = secrets.token_urlsafe(32)
        with change() as state:
            state["tagkeys"] = {**{k: v for k, v in state.get("tagkeys", {}).items() if v != uid}, _hash(key): uid}
        return key

def tag_owner(key):
    uid = read().get("tagkeys", {}).get(_hash(key or ""))
    if not uid: raise Error("unknown key", 401)
    return _member(uid)

def owner(key):
    """Whose tickets key this is: a member, still."""
    uid = read()["keys"].get(_hash(key or ""))
    if not uid: raise Error("unknown key", 401)
    return _member(uid)

# ---- colleagues ----
def people(key):
    """{username: mail address} of everyone with Chat, for a holder of a tickets key: the
    app draws a person in the colour Mail gives that address."""
    if not read()["keys"].get(_hash(key or "")): raise Error("unknown key", 401)
    return {uid: p.mail for uid, p in directory.members().items()}

# ---- tickets ----
_tickets = {}                                             # sha256(ticket) -> (uid, expiry)
_tickets_lock = threading.Lock()

def drop_tickets(uid):
    with _tickets_lock:
        for t in [t for t, (who, _) in _tickets.items() if who == uid]: del _tickets[t]

def new_ticket(key):
    uid = read()["keys"].get(_hash(key or ""))
    if not uid: raise Error("unknown key", 401)
    with _tickets_lock:
        now = time.time()
        for t in [t for t, (_, end) in _tickets.items() if end < now]: del _tickets[t]
        if sum(who == uid for who, _ in _tickets.values()) >= MAX_TICKETS: raise Error("too many tickets", 429)
        ticket = secrets.token_urlsafe(32)
        _tickets[_hash(ticket)] = (uid, now + TICKET_SECONDS)
        return ticket

def redeem(ticket):
    """The token a live connection starts with; a ticket works once."""
    with _tickets_lock: uid, end = _tickets.pop(_hash(ticket or ""), (None, 0))
    if not uid or end < time.time(): raise Error("bad ticket", 401)
    with locked(uid):
        rec = record(uid)
        if not rec or not rec.get("active"): raise Error("bad ticket", 401)
        return access_token(uid, rec, LIVE)               # Chatto ends a live connection when its token expires

# ---- defaults ----
# What konbi lets everyone do that Chatto doesn't by itself (wiki decision 90). Each is set
# once, so that what an administrator changes later stays.
DEFAULTS = ("room.create",)

def set_defaults():
    missing = [p for p in DEFAULTS if p not in read().get("defaults", [])]
    if not missing: return
    token = _service_token()
    for permission in missing:
        status, d = chatto.api("/api/connect/chatto.admin.v1.AdminPermissionService/SetRolePermission",
                               {"roleName": "everyone", "permission": permission, "decision": "PERMISSION_DECISION_ALLOW",
                                "scope": {"kind": "PERMISSION_SCOPE_KIND_SERVER"}}, token)
        if status != 200: raise Error(f"default {permission}: {status} {d.get('message')}")
        with change() as state: state.setdefault("defaults", []).append(permission)
        log(f"chat: everyone may now {permission}")

# The rooms a team starts with, everyone in each: (name, the room Chatto makes at its first start
# and that takes this name, description, only administrators write). Each is set once: what is
# renamed, changed or archived afterwards stays so.
ROOMS = (("general", "general", "The whole team", False),
         ("announcements", "announcements", "News not to miss", True),
         ("help", None, "A question, a helping hand", False),
         ("coffee-break", None, "Everything else", False))
LOBBY = "Rooms"
# The names these rooms had before: a server that got them keeps them, and gets no second set.
FORMER_ROOMS = ("général", "annonces", "entraide", "pause-café")

def _call(method, body, token):
    status, d = chatto.api(f"/api/connect/chatto.{method}", body, token)
    if status != 200: raise Error(f"{method.split('/')[-1]}: {status} {d.get('message')}")
    return d

def order_rooms():
    """The starting rooms at the top of the menu, in ROOMS' order. Once."""
    if read().get("roomsOrdered") or len(read().get("rooms", [])) < len(ROOMS): return
    token = _service_token()
    groups = _call("admin.v1.AdminRoomLayoutService/ListRoomGroups", {}, token).get("groups") or []
    for group in groups:
        ids = {i["room"]["name"]: i["room"]["id"] for i in group.get("items") or [] if "room" in i}
        names = [r[0] for r in ROOMS if r[0] in ids]
        for name, following in reversed(list(zip(names, names[1:]))):      # each before the next, last first
            _call("admin.v1.AdminRoomLayoutService/MoveSidebarItem",
                  {"item": {"roomId": ids[name]}, "groupId": group["id"], "before": {"roomId": ids[following]}}, token)
    with change() as state: state["roomsOrdered"] = True
    log("chat: rooms in order")

def set_rooms():
    done = read().get("rooms", [])
    if set(done) & set(FORMER_ROOMS): return
    missing = [r for r in ROOMS if r[0] not in done]
    if not missing: return
    token = _service_token()
    groups = _call("admin.v1.AdminRoomLayoutService/ListRoomGroups", {}, token).get("groups") or []
    if not groups:
        groups = [_call("admin.v1.AdminRoomLayoutService/CreateRoomGroup", {"name": LOBBY}, token)["group"]]
    elif groups[0]["name"] == "Lobby":                    # Chatto's own name for its first group
        _call("admin.v1.AdminRoomLayoutService/UpdateRoomGroup",
              {"groupId": groups[0]["id"], "name": LOBBY, "updateMask": "name"}, token)
    rooms = {i["room"]["name"]: i["room"] for g in groups for i in g.get("items") or [] if "room" in i}
    for name, own, description, admins_only in missing:
        room = rooms.get(name) or rooms.get(own)
        wanted = {"name": name, "description": description, "universal": True}
        if room:
            _call("api.v1.RoomService/UpdateRoom", {"roomId": room["id"], **wanted, "updateMask": "name,description,universal"}, token)
        else:
            room = _call("api.v1.RoomService/CreateRoom", {"groupId": groups[0]["id"], **wanted}, token)["room"]
        if admins_only:
            for role, decision in (("everyone", "DENY"), ("admin", "ALLOW")):
                _call("admin.v1.AdminPermissionService/SetRolePermission",
                      {"roleName": role, "permission": "message.post", "decision": f"PERMISSION_DECISION_{decision}",
                       "scope": {"kind": "PERMISSION_SCOPE_KIND_ROOM", "id": room["id"]}}, token)
        with change() as state: state.setdefault("rooms", []).append(name)
        log(f"chat: room {name}")

# ---- a closed room for an LLDAP group ----
# CHAT_GROUP_ROOMS="group name=room name;...": the people of each group, and only they, are in that room.
# The group's members get a role of Chatto's, and the room is closed to everyone else.
ROOM_ONLY = ("room.join", "room.list", "message.read")                         # denied to everyone, allowed to the role
ROOM_PLUS = ("message.post", "message.post-in-thread", "message.react", "message.attach")

def group_rooms():
    pairs = (x.split("=", 1) for x in os.environ.get("CHAT_GROUP_ROOMS", "").split(";") if "=" in x)
    return [(g.strip(), r.strip()) for g, r in pairs if g.strip() and r.strip()]

def _role_of(group): return "group-" + re.sub(r"[^a-z0-9]+", "-", group.lower()).strip("-")[:40]

def _perm(role, permission, decision, room_id, token):
    _call("admin.v1.AdminPermissionService/SetRolePermission", {"roleName": role, "permission": permission,
          "decision": f"PERMISSION_DECISION_{decision}", "scope": {"kind": "PERMISSION_SCOPE_KIND_ROOM", "id": room_id}}, token)

def set_group_room(group, name, people):
    """One group's room: made once and closed, then its members kept in step. `people`: {uid: record}."""
    wanted = directory.group_members(group)
    if wanted is None: return                              # the directory can't say: change nothing
    token = _service_token(); role = _role_of(group)
    state = read().get("groupRooms", {}).get(name)
    if not state:
        groups = _call("admin.v1.AdminRoomLayoutService/ListRoomGroups", {}, token).get("groups") or []
        if not groups: return
        try: _call("admin.v1.AdminRoleService/CreateRole", {"name": role, "displayName": group[:60], "description": f"Members of the group {group}"}, token)
        except Error as e:
            if "exist" not in str(e).lower() and "already" not in str(e).lower(): raise
        room = _call("api.v1.RoomService/CreateRoom", {"groupId": groups[0]["id"], "name": name, "description": f"Room of the group {group}", "universal": False}, token)["room"]
        for permission in ROOM_ONLY:                      # shut first, then open to the role
            _perm("everyone", permission, "DENY", room["id"], token)
            _perm(role, permission, "ALLOW", room["id"], token)
        for permission in ROOM_PLUS: _perm(role, permission, "ALLOW", room["id"], token)
        state = {"roomId": room["id"], "role": role, "members": []}
        with change() as s: s.setdefault("groupRooms", {})[name] = state
        log(f"chat: closed room {name} for the group {group}")
    members = set(state["members"])
    for uid in sorted((wanted & set(people)) - members):
        rec = people[uid]
        chatto.operator("AssignRole", {"userId": rec["id"], "roleName": state["role"]})
        _call("api.v1.RoomService/AddMember", {"roomId": state["roomId"], "userId": rec["id"]}, token)
        members.add(uid); log(f"chat: {uid} is in {name}")
    for uid in sorted(members - wanted):
        rec = people.get(uid)
        if rec:
            _call("api.v1.RoomService/RemoveMember", {"roomId": state["roomId"], "userId": rec["id"]}, token)
            chatto.operator("RevokeRole", {"userId": rec["id"], "roleName": state["role"]})
        members.discard(uid); log(f"chat: {uid} left {name}")
    if members != set(state["members"]):
        with change() as s: s["groupRooms"][name]["members"] = sorted(members)

# ---- directory sync ----
def sync_once():
    everyone = directory.members()
    if not everyone: return                               # directory trouble: change nothing
    try: set_defaults()
    except Exception as e: log(f"chat defaults: {e}")                              # tried again next time
    try: set_rooms(); order_rooms()
    except Exception as e: log(f"chat rooms: {e}")
    known = {}
    if PROVIDER:
        try: share_members(everyone); known = subjects()
        except Exception as e: log(f"chat sign-in links: {e}")                      # accounts still are
    for uid, p in everyone.items():
        if uid == SERVICE: continue
        try:
            with locked(uid):
                rec = ensure(p)
                keep_login(uid, rec)
                set_name(uid, rec, p.name); set_admin(uid, rec, p.admin)
                if PROVIDER: link(uid, rec, known.get(uid))
        except Exception as e: log(f"chat account {uid}: {e}")                      # the others still are
    for group, name in group_rooms():
        try: set_group_room(group, name, {u: r for u, r in read()["people"].items() if u in everyone})
        except Exception as e: log(f"chat group room {name}: {e}")
    for uid in [u for u in read()["people"] if u != SERVICE and u not in everyone]:
        try:
            with locked(uid):
                now = directory.lookup(uid)               # may have changed since the list was read
                rec = record(uid)
                if not rec or (now and now.member) or not rec.get("active", True): continue
                if chatto.exists(rec["id"]): set_active(uid, rec, False)
                else: forget(uid)
        except Exception as e: log(f"chat account {uid}: not deactivated: {e}")
