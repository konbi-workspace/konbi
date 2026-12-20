"""Chat's account service: two ports, internal network only (no Caddy route).

8003  POST /provision  Bulwark's plugin proxy (konbi patch, lib/plugin-secrets/provision.ts):
      {pluginId, credentialId, username, ts} signed with PROVISION_SECRET -> {secret, origin}
      POST /latest     {username, ts}, signed the same way -> what a notification says (signals.py)
        chat/api       a Chatto access token of the person
        chat/tickets   the person's key for /ticket
        chat/memos     a Memos token of the person (memos.py)
        news/memos     another one, for Feed's "Publish to Memos"; photos/memos for Photos'
8005  POST /ticket     Authorization: Bearer <chat/tickets key>       -> {ticket}
      POST /meet       the same key, {room?, name?}                   -> {url, invite, room} (meet.py)
      POST /people     the same key                                   -> {people: {uid: mail}, web}
      POST /redeem     X-Relay-Secret, {ticket} -> {token}            chat-relay only
"""
import hashlib, hmac, json, os, threading, time
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
import accounts, chatto, directory, meet, memos, signals
import tagged

PROVISION_SECRET = os.environ.get("PROVISION_SECRET", "").encode()
RELAY_SECRET = os.environ.get("CHAT_RELAY_SECRET", "")
ORIGIN = os.environ.get("CHAT_SERVICE_ORIGIN", "http://chat-service:8005")
WEB = os.environ.get("CHAT_PUBLIC_URL", "")               # links to places in Chat start with it
SECONDS = int(os.environ.get("CHAT_SYNC_SECONDS", "300"))
MAX_AGE = 120
MAX_BODY = 4096

class Handler(BaseHTTPRequestHandler):
    server_version = "konbi-chat"
    timeout = 30

    def log_message(self, fmt, *args): pass                   # nothing about who opens Chat when

    def send(self, code, body):
        raw = json.dumps(body).encode()
        self.send_response(code); self.send_header("Content-Type", "application/json")
        self.send_header("Content-Length", str(len(raw))); self.send_header("Cache-Control", "no-store")
        self.end_headers(); self.wfile.write(raw)

    def do_GET(self):
        self.send(200 if self.path == "/healthz" else 404, {"ok": self.path == "/healthz"})

    def do_POST(self):
        try: n = int(self.headers.get("Content-Length") or 0)
        except ValueError: n = -1
        if not 0 <= n <= MAX_BODY: return self.send(400, {"error": "bad body"})
        try: self.answer(self.rfile.read(n))
        except chatto.Error as e:
            if e.status >= 500: accounts.log(f"chat: {e}")
            self.send(e.status, {"error": str(e) if e.status < 500 else "upstream"})
        except Exception as e:
            accounts.log(f"chat: {type(e).__name__}: {str(e)[:200]}"); self.send(502, {"error": "upstream"})

class Provision(Handler):
    """Calls signed with PROVISION_SECRET: Bulwark asking for a person's keys."""
    def answer(self, body):
        if self.path not in ("/provision", "/latest"): return self.send(404, {"error": "not found"})
        if len(PROVISION_SECRET) < 32: return self.send(503, {"error": "not configured"})
        want = hmac.new(PROVISION_SECRET, body, hashlib.sha256).hexdigest()
        if not hmac.compare_digest(want.encode(), self.headers.get("X-Provision-Signature", "").encode()):
            return self.send(401, {"error": "bad signature"})
        req = chatto.parse(body)
        try: age = abs(time.time() - float(req["ts"]))
        except (KeyError, TypeError, ValueError): return self.send(400, {"error": "bad json"})
        if age > MAX_AGE: return self.send(401, {"error": "stale"})
        if self.path == "/latest":                # the webmail, for the person it has signed in
            uid = directory.signed_in(req.get("username"))
            if not uid or not accounts.record(uid): return self.send(403, {"error": "no access"})
            return self.send(200, signals.latest(uid))
        kind = f"{req.get('pluginId')}/{req.get('credentialId')}"
        issue = {"chat/api": (accounts.issue_api, chatto.URL), "chat/tickets": (accounts.issue_tickets_key, ORIGIN),
                 "chat/memos": (memos.issue, memos.URL),
                 "news/memos": (lambda uid: memos.issue(uid, "feed"), memos.URL),     # Feed publishes there
                 "photos/memos": (lambda uid: memos.issue(uid, "photos"), memos.URL),   # and Photos
                 "tags/chat": (accounts.issue_tag_key, ORIGIN),                        # the Tags app finds messages
                 "tags/memos": (lambda uid: memos.issue(uid, "tags"), memos.URL)      # the Tags panel reads them
                 }.get(kind)
        if not issue: return self.send(404, {"error": "unknown credential"})
        uid = directory.signed_in(req.get("username"))
        if not uid: return self.send(403, {"error": "no access"})
        self.send(200, {"secret": issue[0](uid), "origin": issue[1], "username": uid})
        accounts.log(f"chat: {kind} issued to {uid}")

class Tickets(Handler):
    def answer(self, body):
        if self.path == "/meet":
            kind, _, key = (self.headers.get("Authorization") or "").partition(" ")
            return self.send(200, meet.join(accounts.owner(key.strip() if kind == "Bearer" else ""), chatto.parse(body)))
        if self.path == "/tagged":
            kind, _, key = (self.headers.get("Authorization") or "").partition(" ")
            return self.send(200, tagged.messages(accounts.tag_owner(key.strip() if kind == "Bearer" else ""), chatto.parse(body).get("tag")))
        if self.path in ("/ticket", "/people"):
            kind, _, key = (self.headers.get("Authorization") or "").partition(" ")
            key = key.strip() if kind == "Bearer" else ""
            if self.path == "/ticket": return self.send(200, {"ticket": accounts.new_ticket(key)})
            return self.send(200, {"people": accounts.people(key), "web": WEB})
        if self.path == "/redeem":
            given = self.headers.get("X-Relay-Secret", "")
            if len(RELAY_SECRET) < 32 or not hmac.compare_digest(given.encode(), RELAY_SECRET.encode()):
                return self.send(403, {"error": "forbidden"})
            data = chatto.parse(body)
            return self.send(200, {"token": accounts.redeem(str(data.get("ticket") or "") if isinstance(data, dict) else "")})
        self.send(404, {"error": "not found"})

def sync_loop():
    time.sleep(10)
    while True:
        for sync in (accounts.sync_once, memos.sync_once):
            try: sync()
            except Exception as e: accounts.log(f"chat sync: {e}")
        time.sleep(SECONDS)

def main():
    threading.Thread(target=sync_loop, daemon=True).start()
    threading.Thread(target=signals.loop, daemon=True).start()
    provision = ThreadingHTTPServer(("0.0.0.0", 8003), Provision)
    threading.Thread(target=provision.serve_forever, daemon=True).start()
    accounts.log("chat service on :8003 (keys) and :8005 (tickets)")
    ThreadingHTTPServer(("0.0.0.0", 8005), Tickets).serve_forever()

if __name__ == "__main__":
    main()
