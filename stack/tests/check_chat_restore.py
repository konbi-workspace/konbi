"""The two ends of tests/run_chat_restore.sh, inside the account service's container:
"write" posts MARK in general as bob; "read" signs bob in with the restored password and
looks for it."""
import json, os, sys, time, uuid
sys.path.insert(0, "/app"); import accounts as a, chatto
mark = os.environ["MARK"]
def call(method, body, token):
    status, data = chatto.api(f"/api/connect/chatto.api.v1.{method}", body, token)
    if status != 200 and "already" not in json.dumps(data): sys.exit(f"FAIL {method}: {status} {data.get('code')} {data.get('message')}")
    return data
def room(node):
    if isinstance(node, dict):
        if node.get("name") == "general" and str(node.get("id", "")).startswith("R"): return node["id"]
        node = list(node.values())
    if isinstance(node, list): return next((f for f in map(room, node) if f), None)

if sys.argv[1] == "write":
    token = a.issue_api("bob")
    general = room(call("RoomDirectoryService/ListRooms", {}, token))
    call("RoomService/JoinRoom", {"roomId": general}, token)
    call("MessageService/CreateMessage", {"roomId": general, "body": mark, "idempotencyKey": str(uuid.uuid4())}, token)
    print(f"PASS written: {mark}")
else:
    rec = a.record("bob")
    status, d = chatto.api("/auth/login", {"login": "bob", "password": rec["password"]})
    if status != 200: sys.exit(f"FAIL bob's restored password: {status}")
    print("PASS bob signs in with the restored password")
    token = d["token"]
    general = room(call("RoomDirectoryService/ListRooms", {}, token))
    for _ in range(30):                                   # Chatto rebuilds its views after a start
        if mark in json.dumps(call("RoomService/GetRoomEvents", {"roomId": general, "limit": 50}, token)): break
        time.sleep(2)
    else: sys.exit("FAIL the message is not there")
    print("PASS the message written before the backup is there")
    users = {m["user"]["login"] for m in chatto.operator("ListUsers", {}).get("users", [])}
    if not {"alice", "bob", "konbi-service"} <= users: sys.exit(f"FAIL accounts: {sorted(users)}")
    print(f"PASS {len(users)} accounts restored")
    print("ok: True")
