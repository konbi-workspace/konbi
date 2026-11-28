"""Load for a throwaway Chat (chat_load.yaml): PEOPLE accounts, each with a live connection
through chat-relay, then MESSAGES messages in one room that all of them receive.
Prints "PHASE <name>" lines for the memory sampler."""
import asyncio, http.client, http.server, json, os, random, secrets, socket, threading, time, urllib.error, urllib.request, uuid
from websockets.asyncio.client import connect
from websockets.exceptions import ConnectionClosed

PEOPLE, MESSAGES = int(os.environ["PEOPLE"]), int(os.environ["MESSAGES"])
SENDERS = 10
TOKENS = {}

class Unix(http.client.HTTPConnection):
    def connect(self):
        self.sock = socket.socket(socket.AF_UNIX); self.sock.settimeout(30); self.sock.connect("/run/chat-op/operator.sock")

def operator(method, body):
    c = Unix("localhost", timeout=30)
    c.request("POST", f"/api/connect/chatto.operator.v1.OperatorUserService/{method}", json.dumps(body),
              {"Content-Type": "application/json", "Connect-Protocol-Version": "1"})
    r = c.getresponse(); data = r.read(); c.close()
    if r.status != 200: raise SystemExit(f"operator {method}: {r.status} {data[:200]}")
    return json.loads(data)

def api(path, body, token=None):
    """Retries what Chatto asks to have retried: rate limits, and writes that collided."""
    headers = {"Content-Type": "application/json", **({"Authorization": f"Bearer {token}"} if token else {})}
    for attempt in range(30):
        try:
            with urllib.request.urlopen(urllib.request.Request("http://chatto:4000" + path, json.dumps(body).encode(), headers), timeout=30) as r:
                return json.load(r)
        except urllib.error.HTTPError as e:
            if e.code not in (409, 429): raise SystemExit(f"{path}: {e.code} {e.read()[:200]}")
            error = e.read()
            if e.code == 409 and b'"aborted"' not in error: raise SystemExit(f"{path}: {e.code} {error[:200]}")
            api.retried[e.code] += 1; time.sleep((0.1 if e.code == 409 else 1) * (1 + random.random()))
    raise SystemExit(f"{path}: still refused")
api.retried = {409: 0, 429: 0}

def call(method, body, token): return api(f"/api/connect/chatto.api.v1.{method}", body, token)

class Redeem(http.server.BaseHTTPRequestHandler):        # what chat-relay asks of the account service
    def do_POST(self):
        ticket = json.loads(self.rfile.read(int(self.headers["Content-Length"])))["ticket"]
        out = json.dumps({"token": TOKENS[ticket]}).encode()
        self.send_response(200); self.send_header("Content-Length", str(len(out))); self.end_headers(); self.wfile.write(out)
    def log_message(self, *a): pass

def phase(name): print(f"PHASE {name}", flush=True)

busy = 0

async def listen(ticket, counts, ready):
    global busy
    while True:
        try:
            async with connect(f"ws://relay:8080/chat-relay?t={ticket}", max_size=None, open_timeout=60) as ws:
                await ws.send(bytes([0x08, 4, 0x20, 2]))      # protocol_version 4, initial_state SNAPSHOT
                async for frame in ws:
                    if frame[:1] == b"\x2a": ready.add(ticket)    # field 5: the snapshot
                    counts[ticket] = counts.get(ticket, 0) + 1
            return
        except ConnectionClosed as e:
            # Chatto catches up only a few connections at once; it asks the others to retry.
            if not (e.rcvd and e.rcvd.code == 1013): raise
            busy += 1; await asyncio.sleep(1 + random.random())

async def everyone(counts, ready):
    """All connections opened at once; the tasks, and the seconds until each had its state."""
    global busy
    busy, start = 0, time.time()
    ready.clear()
    tasks = [asyncio.create_task(listen(t, counts, ready)) for t in TOKENS]
    while len(ready) < PEOPLE and time.time() - start < 120: await asyncio.sleep(0.1)
    print(f"connections with their state: {len(ready)}/{PEOPLE} after {time.time() - start:.1f}s, {busy} asked to retry", flush=True)
    return tasks

def find_room(node):
    if isinstance(node, dict):
        if node.get("name") and node.get("id") and str(node["id"]).startswith("R"): return node["id"]
        node = list(node.values())
    if isinstance(node, list):
        return next((f for f in map(find_room, node) if f), None)

async def main():
    server = http.server.ThreadingHTTPServer(("0.0.0.0", 8005), Redeem)
    threading.Thread(target=server.serve_forever, daemon=True).start()
    for _ in range(90):
        try: urllib.request.urlopen("http://chatto:4000/", timeout=5); break
        except urllib.error.HTTPError: break
        except OSError: await asyncio.sleep(1)
    await asyncio.sleep(10); phase("idle"); await asyncio.sleep(20)
    phase("accounts")
    for i in range(PEOPLE):
        password = secrets.token_urlsafe(30)
        operator("CreateUser", {"login": f"load{i}", "displayName": f"Load {i}", "password": password, "verifiedEmail": f"load{i}@example.com"})
        TOKENS[f"t{i}"] = api("/auth/login", {"login": f"load{i}", "password": password})["token"]
    first = TOKENS["t0"]
    room = find_room(call("RoomDirectoryService/ListRooms", {}, first))
    if not room:
        operator_user = operator("ListUsers", {"search": "load0"})["users"][0]
        operator("AssignRole", {"userId": operator_user.get("id") or operator_user["user"]["id"], "roleName": "admin"})
        groups = call("RoomDirectoryService/ListRoomGroups", {}, first)
        group = (groups.get("groups") or groups.get("roomGroups"))[0]
        group = group.get("id") or group["group"]["id"]
        room = call("RoomService/CreateRoom", {"name": "load", "groupId": group}, first)["room"]["id"]
    for token in TOKENS.values():
        try: call("RoomService/JoinRoom", {"roomId": room}, token)
        except SystemExit as e:
            if "already" not in str(e): raise
    phase("connected")
    counts, ready = {}, set()
    tasks = await everyone(counts, ready)
    await asyncio.sleep(20)
    phase("messages")
    start, queue, before = time.time(), list(range(MESSAGES)), sum(counts.values())
    async def send(worker):
        while queue:
            n = queue.pop()
            token = TOKENS[f"t{n % PEOPLE}"]
            message = {"roomId": room, "body": f"load message {n}: " + "lorem ipsum " * 12, "idempotencyKey": str(uuid.uuid4())}
            await asyncio.to_thread(call, "MessageService/CreateMessage", message, token)
    await asyncio.gather(*(send(w) for w in range(SENDERS)))
    took = time.time() - start
    await asyncio.sleep(10)
    print(f"sent {MESSAGES} in {took:.0f}s ({MESSAGES / took:.0f}/s); collided and retried {api.retried[409]}, rate limited {api.retried[429]}; "
          f"frames received {sum(counts.values()) - before}; connections open {sum(not t.done() for t in tasks)}/{PEOPLE}", flush=True)
    phase("reconnect")
    for t in tasks: t.cancel()
    await asyncio.gather(*tasks, return_exceptions=True)
    tasks = await everyone(counts, ready)
    await asyncio.sleep(15)
    phase("after")
    await asyncio.sleep(120)
    phase("end")
    for t in tasks: t.cancel()
    await asyncio.gather(*tasks, return_exceptions=True)
    server.shutdown()

asyncio.run(main())
