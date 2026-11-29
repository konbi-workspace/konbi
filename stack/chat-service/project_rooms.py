"""A room for every project, in Chat's room group "Projects" (wiki decision 91).

The directory says what there is: a project is a group marked `konbiproject`
(bulwark-projects SPEC), its members are its team. Each active project has a room that only
the team can see, read and join; the room's members follow the team. A renamed project
renames its room. An archived or removed project's room is archived, never deleted, and
comes back with the project. A room belongs to the directory entry, not to a name, so a new
project under an old name starts empty. The konbi service account makes and keeps them.
"""
import accounts, chatto, directory

GROUP = "Projects"
NAME_MAX = 30                     # Chatto's limit; names are unique, whatever the case
NAMES_TRIED = 9
PRIVATE = ("room.list", "room.join")
SHOWN = 10                        # messages on a project's page
TEXT = 2000                       # characters of one

def call(method, body, token):
    status, data = chatto.api(f"/api/connect/chatto.{method}", body, token)
    if status != 200: raise chatto.Error(f"{method.split('/')[-1]}: {status} {data.get('message')}", status)
    return data

def decide(role, permission, decision, kind, scope, token):
    call("admin.v1.AdminPermissionService/SetRolePermission",
         {"roleName": role, "permission": permission, "decision": f"PERMISSION_DECISION_{decision}",
          "scope": {"kind": f"PERMISSION_SCOPE_KIND_{kind}", "id": scope}}, token)

def room_name(name, n=1):
    """The project's name as a room's: shortened to fit, numbered when taken."""
    tail = "" if n == 1 else f" {n}"
    if len(name) + len(tail) > NAME_MAX: name = name[:NAME_MAX - len(tail) - 1].rstrip() + "…"
    return name + tail

def description(project):
    return f"{project.name} · {project.ref}" if project.ref else project.name

def named(method, body, name, token):
    """A call that gives a room this project's name, or the next free one like it."""
    for n in range(1, NAMES_TRIED + 1):
        try: return call(method, {**body, "name": room_name(name, n)}, token)
        except chatto.Error as e:
            if e.status != 409 or n == NAMES_TRIED: raise

def saved():
    return accounts.read().get("projectRooms") or {"group": None, "rooms": {}}

def save(group=None, who=None, room=None):
    with accounts.change() as state:
        kept = state.setdefault("projectRooms", {"group": None, "rooms": {}})
        if group: kept["group"] = group
        if who: kept["rooms"][who] = room

def ensure_group(groups, token):
    """The id of the group "Projects", where only administrators make rooms."""
    kept = saved()["group"]
    if any(g["id"] == kept for g in groups): return kept
    found = next((g for g in groups if g["name"] == GROUP), None)
    group = found["id"] if found else call("admin.v1.AdminRoomLayoutService/CreateRoomGroup", {"name": GROUP}, token)["group"]["id"]
    decide("everyone", "room.create", "DENY", "GROUP", group, token)
    decide("admin", "room.create", "ALLOW", "GROUP", group, token)     # the service is one
    save(group=group)                                                  # last: a failure is tried again
    return group

def members(room, token):
    found, offset = set(), 0
    while True:
        data = call("api.v1.RoomService/ListMembers", {"roomId": room, "page": {"limit": 100, "offset": offset}}, token)
        ids = data.get("userIds") or []
        found.update(ids); offset += len(ids)
        if not ids or not data.get("page", {}).get("hasMore"): return found

def keep_members(room, project, token):
    people = accounts.read()["people"]
    team = {people[u]["id"] for u in project.members
            if u != accounts.SERVICE and u in people and people[u].get("active", True)}
    ours = {rec["id"] for u, rec in people.items() if u != accounts.SERVICE}   # bots and others stay
    have = members(room, token)
    for user in sorted(team - have): call("api.v1.RoomService/AddMember", {"roomId": room, "userId": user}, token)
    for user in sorted((have - team) & ours): call("api.v1.RoomService/RemoveMember", {"roomId": room, "userId": user}, token)

def keep_room(project, group, rooms, token):
    rec = saved()["rooms"].get(project.who)
    room = rooms.get(rec["id"]) if rec else None
    if not room:
        if project.archived: return                       # none is made for a finished project
        room = named("api.v1.RoomService/CreateRoom", {"groupId": group, "description": description(project)},
                     project.name, token)["room"]
        rec = {"id": room["id"], "name": project.name, "ref": project.ref, "private": False}
        save(who=project.who, room=rec)
        accounts.log(f"chat: room for project {project.name}")
    if not rec["private"]:                                # before anyone is in it
        for permission in PRIVATE: decide("everyone", permission, "DENY", "ROOM", rec["id"], token)
        rec["private"] = True; save(who=project.who, room=rec)
    if project.archived:
        if not room.get("archived"): call("api.v1.RoomService/ArchiveRoom", {"roomId": rec["id"]}, token)
        return
    if room.get("archived"): call("api.v1.RoomService/UnarchiveRoom", {"roomId": rec["id"]}, token)
    if (rec["name"], rec["ref"]) != (project.name, project.ref):
        # Only when the project changes: a name an administrator gave the room stays until then.
        body = {"roomId": rec["id"], "description": description(project), "updateMask": "name,description"}
        named("api.v1.RoomService/UpdateRoom", body, project.name, token)
        rec.update(name=project.name, ref=project.ref); save(who=project.who, room=rec)
    keep_members(rec["id"], project, token)

def messages(uid, name):
    """The newest messages of a project's room, newest first, read as uid: what the project's
    page shows. {"room": id or None while there is none, "messages": [...]}. Messages of
    threads are counted on the one that started them."""
    project = next((p for p in directory.projects().values() if p.name == name), None)
    if not project or uid not in project.members: raise chatto.Error("not in this project", 403)
    token = accounts.issue_api(uid)                       # refuses someone without Chat
    rec = saved()["rooms"].get(project.who)
    if not rec: return {"room": None, "messages": []}
    try: page = call("api.v1.RoomService/GetRoomEvents", {"roomId": rec["id"], "limit": 50}, token)["page"]
    except chatto.Error as e:
        if e.status != 403: raise
        return {"room": None, "messages": []}             # not in the room yet: the next sync adds them
    users, people = (page.get("includes") or {}).get("users") or {}, directory.members()
    found = []
    for event in reversed(page.get("events") or []):
        m = (event.get("messagePosted") or {}).get("message")
        if not m or m.get("deletedAt"): continue
        user = users.get(m.get("actorId")) or {}
        person = people.get(user.get("login"))
        thread = m.get("thread") or {}
        text = str(m.get("body") or "")
        found.append({"id": m["id"], "at": m.get("createdAt"), "name": user.get("displayName") or user.get("login") or "",
                      "mail": person.mail if person else "", "text": text[:TEXT] + ("…" if len(text) > TEXT else ""),
                      "files": [f.get("filename") or "" for f in m.get("attachments") or []],
                      "replies": int(thread.get("replyCount") or 0)})
        if len(found) == SHOWN: break
    return {"room": rec["id"], "messages": found}

def sync():
    projects = directory.projects()
    if not projects and saved()["rooms"]: return          # directory trouble: change nothing
    token = accounts._service_token()
    groups = call("admin.v1.AdminRoomLayoutService/ListRoomGroups", {}, token).get("groups") or []
    group = ensure_group(groups, token)
    rooms = {i["room"]["id"]: i["room"] for g in groups for i in g.get("items") or [] if "room" in i}
    for project in projects.values():
        try: keep_room(project, group, rooms, token)
        except Exception as e: accounts.log(f"chat: room of project {project.name}: {e}")      # the others still are
    for who, rec in saved()["rooms"].items():
        room = rooms.get(rec["id"])
        if who in projects or not room or room.get("archived"): continue
        try: call("api.v1.RoomService/ArchiveRoom", {"roomId": rec["id"]}, token)
        except Exception as e: accounts.log(f"chat: room of the removed project {rec['name']}: {e}")
