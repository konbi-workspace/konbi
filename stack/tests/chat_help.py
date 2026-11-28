"""Server-side steps of tests/run_chat.sh and run_chat_talk.sh, inside the account service's container:
  prepare        alice and bob in general and announcements, a direct message from bob,
                 everything read for alice; prints the two account identifiers
  post <room> <mark>   bob writes in that room
  read <room>          alice has read that room
  history <room> <n> <mark>   bob writes n numbered messages there ("dm": to alice)
  slow           a room "slow-check" with both in it and 10 seconds of slow mode
  slow_off       that room without slow mode, archived (bob is an admin for these two
                 steps only)
  people         a room "people-check" with alice in it, who may pin, write its notice and
                 invite there; bob is not in it
  people_off     those permissions and the notice gone, the room archived
  no_camera      alice may not use camera or screen in calls in general
  no_join        alice may not join calls in general
  permissions_back  alice's call permissions there as before
  admin_on       bob is an admin, administrator powers off; leftovers of earlier runs of
                 e2e_chat_admin gone
  admin_off      what that check made is gone or archived, bob is no admin
  roles_on       as admin_on, then the room "admin-check" is open with alice in it
  roles_off      e2e_chat_roles' roles, suspensions and settings of alice are gone, her
                 account works, the room is archived, bob is no admin
  server_on      bob is an owner, powers off; the room "admin-check" is open with alice in
                 it; leftovers of earlier runs of e2e_chat_server gone
  server_off     that check's bots, codes, neighbours, blocked names, message and logo are
                 gone, the room is archived, bob is no owner"""
import json, os, sys, time, uuid
sys.path.insert(0, "/app"); import accounts as a, chatto

def call(method, body, token):
    status, data = chatto.api(f"/api/connect/chatto.api.v1.{method}", body, token)
    if status != 200 and "already" not in json.dumps(data): sys.exit(f"{method}: {status} {data.get('code')} {data.get('message')}")
    return data
def rooms(node, out):
    if isinstance(node, dict):
        if node.get("name") and str(node.get("id", "")).startswith("R"): out[node["name"]] = node["id"]
        node = list(node.values())
    if isinstance(node, list):
        for n in node: rooms(n, out)
    return out
def say(room, body, token):
    call("MessageService/CreateMessage", {"roomId": room, "body": body, "idempotencyKey": str(uuid.uuid4())}, token)

def operator_rooms(method, body):
    connection = chatto._Unix("localhost", timeout=chatto.TIMEOUT)
    try:
        connection.request("POST", f"/api/connect/chatto.operator.v1.OperatorRoomService/{method}", json.dumps(body),
                           {"Content-Type": "application/json", "Connect-Protocol-Version": "1"})
        answer = connection.getresponse(); data = chatto.parse(answer.read())
    finally: connection.close()
    if answer.status != 200: sys.exit(f"operator {method}: {answer.status} {data.get('code')} {data.get('message')}")
    return data

def admin(method, body, token):
    status, data = chatto.api(f"/api/connect/chatto.admin.v1.{method}", body, token)
    if status != 200: sys.exit(f"{method}: {status} {data.get('code')} {data.get('message')}")
    return data

def as_admin(user_id, work):
    chatto.operator("AssignRole", {"userId": user_id, "roleName": "admin"})
    try:
        # An admin's powers are off until switched on (privileged mode), for this session.
        call("ViewerService/ActivatePrivilegedMode", {}, bob)
        try: work()
        finally: call("ViewerService/DeactivatePrivilegedMode", {}, bob)
    finally: chatto.operator("RevokeRole", {"userId": user_id, "roleName": "admin"})

alice, bob = a.issue_api("alice"), a.issue_api("bob")
by_name = rooms(call("RoomDirectoryService/ListRooms", {}, bob), {})
if sys.argv[1] == "prepare":
    for token in (alice, bob):
        for name in ("general", "announcements"): call("RoomService/JoinRoom", {"roomId": by_name[name]}, token)
    ids = {u: a.record(u)["id"] for u in ("alice", "bob")}
    started = call("RoomService/StartDM", {"participantIds": [ids["alice"]]}, bob)
    room = started.get("room", {}).get("id")
    if not room: sys.exit(f"StartDM answered {sorted(started)}")
    say(room, "a direct message for the check", bob)
    time.sleep(1)
    for name in ("general", "announcements"): call("RoomService/MarkRoomAsRead", {"roomId": by_name[name]}, alice)
    print(f"{ids['alice']} {ids['bob']}")
elif sys.argv[1] == "history":
    if sys.argv[2] == "dm": room = call("RoomService/StartDM", {"participantIds": [a.record("alice")["id"]]}, bob)["room"]["id"]
    else: room = by_name[sys.argv[2]]
    for i in range(1, int(sys.argv[3]) + 1):
        say(room, f"history {i:02d} {sys.argv[4]}", bob)
elif sys.argv[1] in ("slow", "slow_off"):
    on = sys.argv[1] == "slow"
    bob_id = a.record("bob")["id"]
    found = next((r for r in operator_rooms("ListRooms", {}).get("rooms", []) if r.get("name") == "slow-check"), None)
    room = (found or operator_rooms("CreateRoom", {"name": "slow-check", "description": "For checks of slow mode"})["room"])["id"]
    def change():
        if on and found and found.get("archived"): call("RoomService/UnarchiveRoom", {"roomId": room}, bob)
        call("RoomService/UpdateRoom", {"roomId": room, "slowModeSeconds": 10 if on else 0, "updateMask": "slowModeSeconds"}, bob)
        if not on: call("RoomService/ArchiveRoom", {"roomId": room}, bob)
    as_admin(bob_id, change)
    if on:
        for token in (alice, bob): call("RoomService/JoinRoom", {"roomId": room}, token)
elif sys.argv[1] in ("people", "people_off"):
    on = sys.argv[1] == "people"
    bob_id, alice_id = a.record("bob")["id"], a.record("alice")["id"]
    found = next((r for r in operator_rooms("ListRooms", {}).get("rooms", []) if r.get("name") == "people-check"), None)
    room = (found or operator_rooms("CreateRoom", {"name": "people-check", "description": "For checks of members, pins and notices"})["room"])["id"]
    def change():
        if found and found.get("archived"): call("RoomService/UnarchiveRoom", {"roomId": room}, bob)
        for permission in ("message.pin", "room.manage-notice", "room.invite"):
            admin("AdminPermissionService/SetUserPermission", {"userId": alice_id, "permission": permission,
                  "decision": "PERMISSION_DECISION_ALLOW" if on else "PERMISSION_DECISION_NONE",
                  "scope": {"kind": "PERMISSION_SCOPE_KIND_ROOM", "id": room}}, bob)
        call("RoomService/JoinRoom", {"roomId": room}, alice)
        notice = call("RoomService/GetNotice", {"roomId": room}, alice).get("notice", {}) if on else {}
        if notice.get("body"): call("RoomService/ClearNotice", {"roomId": room, "expectedVersion": notice.get("version", "")}, alice)
        chatto.api("/api/connect/chatto.api.v1.RoomService/LeaveRoom", {"roomId": room}, bob)    # refused when he isn't in it
        if not on:
            chatto.api("/api/connect/chatto.api.v1.RoomService/LeaveRoom", {"roomId": room}, alice)
            call("RoomService/ArchiveRoom", {"roomId": room}, bob)
    as_admin(bob_id, change)
elif sys.argv[1] in ("no_camera", "no_join", "permissions_back"):
    alice_id, room = a.record("alice")["id"], by_name["general"]
    denied = {"no_camera": ("call.camera", "call.screenshare"), "no_join": ("call.join",)}.get(sys.argv[1], ())
    def change():
        for permission in ("call.join", "call.camera", "call.screenshare"):
            admin("AdminPermissionService/SetUserPermission", {"userId": alice_id, "permission": permission,
                  "decision": "PERMISSION_DECISION_DENY" if permission in denied else "PERMISSION_DECISION_NONE",
                  "scope": {"kind": "PERMISSION_SCOPE_KIND_ROOM", "id": room}}, bob)
    as_admin(a.record("bob")["id"], change)
elif sys.argv[1] in ("admin_on", "admin_off"):
    bob_id, alice_id = a.record("bob")["id"], a.record("alice")["id"]
    def layout(method, body): return admin(f"AdminRoomLayoutService/{method}", body, bob)
    def change():
        groups = layout("ListRoomGroups", {}).get("groups", [])
        home = next(g["id"] for g in groups if not g["name"].startswith("Admin check"))
        for group in (g for g in groups if g["name"].startswith("Admin check")):
            for item in group.get("items", []):
                if "room" in item: layout("MoveRoomToGroup", {"roomId": item["room"]["id"], "groupId": home})
                else: layout("DeleteSidebarLink", {"linkId": item["sidebarLink"]["id"]})
            layout("DeleteRoomGroup", {"groupId": group["id"]})
        for room in operator_rooms("ListRooms", {}).get("rooms", []):
            if room.get("name") != "admin-check": continue
            if room.get("archived"): call("RoomService/UnarchiveRoom", {"roomId": room["id"]}, bob)
            call("RoomService/UpdateRoom", {"roomId": room["id"], "universal": False, "slowModeSeconds": 0, "updateMask": "universal,slowModeSeconds"}, bob)
            chatto.api("/api/connect/chatto.api.v1.RoomService/RemoveMember", {"roomId": room["id"], "userId": alice_id}, bob)   # refused when she isn't in it
            call("RoomService/ArchiveRoom", {"roomId": room["id"]}, bob)
    as_admin(bob_id, change)
    if sys.argv[1] == "admin_on": chatto.operator("AssignRole", {"userId": bob_id, "roleName": "admin"})
elif sys.argv[1] in ("roles_on", "roles_off"):
    on = sys.argv[1] == "roles_on"
    bob_id, alice_id = a.record("bob")["id"], a.record("alice")["id"]
    found = next((r for r in operator_rooms("ListRooms", {}).get("rooms", []) if r.get("name") == "admin-check"), None)
    room = (found or operator_rooms("CreateRoom", {"name": "admin-check", "description": "For checks of administration"})["room"])["id"]
    everywhere = by_name["general"]
    def change():
        admin("AdminUserService/SetUserDeactivated", {"userId": alice_id, "deactivated": False}, bob)
        for role in admin("AdminRoleService/ListRoles", {}, bob).get("roles", []):
            name = role.get("role", {}).get("name", "")
            if name.startswith("admin-check"): admin("AdminRoleService/DeleteRole", {"name": name}, bob)
        admin("AdminPermissionService/SetUserPermission", {"userId": alice_id, "permission": "message.react",
              "decision": "PERMISSION_DECISION_NONE", "scope": {"kind": "PERMISSION_SCOPE_KIND_ROOM", "id": everywhere}}, bob)
        for s in call("RoomService/ListSuspensions", {"roomId": ""}, bob).get("suspensions", []):
            if s.get("userId") == alice_id: call("RoomService/LiftSuspension", {"roomId": s["roomId"], "userId": alice_id, "reason": "check tidied up"}, bob)
        if found and found.get("archived"): call("RoomService/UnarchiveRoom", {"roomId": room}, bob)
        call("RoomService/UpdateRoom", {"roomId": room, "universal": False, "slowModeSeconds": 0, "updateMask": "universal,slowModeSeconds"}, bob)
        if on: call("RoomService/AddMember", {"roomId": room, "userId": alice_id}, bob)
        else:
            chatto.api("/api/connect/chatto.api.v1.RoomService/RemoveMember", {"roomId": room, "userId": alice_id}, bob)   # refused when she isn't in it
            call("RoomService/ArchiveRoom", {"roomId": room}, bob)
    as_admin(bob_id, change)
    if on: chatto.operator("AssignRole", {"userId": bob_id, "roleName": "admin"})
elif sys.argv[1] in ("server_on", "server_off"):
    on = sys.argv[1] == "server_on"
    bob_id, alice_id = a.record("bob")["id"], a.record("alice")["id"]
    pictures = "/tmp/chat-server-check.json"                # whether there was a logo before
    found = next((r for r in operator_rooms("ListRooms", {}).get("rooms", []) if r.get("name") == "admin-check"), None)
    room = (found or operator_rooms("CreateRoom", {"name": "admin-check", "description": "For checks of administration"})["room"])["id"]
    def change():
        if found and found.get("archived"): call("RoomService/UnarchiveRoom", {"roomId": room}, bob)
        for bot in call("BotService/ListBots", {"page": {"limit": 100}}, bob).get("bots", []):
            if bot["user"].get("login", "").startswith("check-bot-"): call("BotService/DeleteBot", {"botUserId": bot["user"]["id"]}, bob)
        for code in admin("AdminInvitationCodeService/ListInvitationCodes", {"page": {"limit": 100}}, bob).get("invitationCodes", []):
            if code.get("note", "").startswith("check ") and code.get("status") == "INVITATION_CODE_STATUS_ACTIVE":
                admin("AdminInvitationCodeService/RevokeInvitationCode", {"id": code["id"]}, bob)
        for n in admin("AdminServerService/ListNeighbors", {}, bob).get("neighbors", []):
            if "check-neighbour-" in n["origin"]: admin("AdminServerService/DeleteNeighbor", {"neighborId": n["id"], "revision": n["revision"]}, bob)
        blocked = admin("AdminServerService/GetServerSecurityConfig", {}, bob).get("blockedUsernames", [])
        kept = [name for name in blocked if not name.startswith("check-blocked-")]
        if kept != blocked: admin("AdminServerService/UpdateBlockedUsernames", {"blockedUsernames": kept, "updateMask": "blockedUsernames"}, bob)
        server = admin("AdminServerService/GetServerConfig", {}, bob)
        if server.get("config", {}).get("motd", "").startswith("check "):
            admin("AdminServerService/UpdateServerConfig", {"motd": "", "updateMask": "motd"}, bob)
        logo = bool(server.get("publicProfile", {}).get("logoUrl"))
        if on:
            with open(pictures, "w") as f: json.dump({"logo": logo}, f)
        else:
            try:
                with open(pictures) as f: before = json.load(f)
            except OSError: before = {"logo": True}                    # unknown: leave it
            if logo and not before["logo"]: admin("AdminServerService/DeleteServerLogo", {}, bob)
            chatto.api("/api/connect/chatto.api.v1.RoomService/RemoveMember", {"roomId": room, "userId": alice_id}, bob)   # refused when she isn't in it
            call("RoomService/ArchiveRoom", {"roomId": room}, bob)
        if on: call("RoomService/AddMember", {"roomId": room, "userId": alice_id}, bob)
    as_admin(bob_id, change)
    # The system page is the owners'.
    chatto.operator("AssignRole" if on else "RevokeRole", {"userId": bob_id, "roleName": "owner"})
elif sys.argv[1] == "read":
    call("RoomService/MarkRoomAsRead", {"roomId": by_name[sys.argv[2]]}, alice)
else:
    say(by_name[sys.argv[2]], f"shell check {sys.argv[3]}", bob)
