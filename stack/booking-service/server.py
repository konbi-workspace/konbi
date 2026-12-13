"""Appointments' service (bulwark-booking). Three ports:

8003  POST /provision   Bulwark's plugin proxy, signed with BOOKING_PROVISION_SECRET -> {secret, origin}
8005  POST /api         Authorization: Bearer <that key>   {op, zone?, lang?, ...}     the plugin, internal network only
        view -> {link, zone, types, bookings, meetings}; save {types}; renew; cancel {token}
        (each then answers as view); join {token} -> {url, invite, title}
8006  GET  /rdv/<handle>[/<type>[?at=]]   the public pages (Caddy: mail.<domain>/rdv/*)
      POST /rdv/<handle>/<type>           takes the appointment
      GET  /rdv/c/<token>                 the guest's appointment; POST cancels it
"""
import hashlib, hmac, json, os, re, threading, time
from datetime import datetime
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from urllib.parse import parse_qs, urlsplit
import booking, directory, pages, slots

SECRET = os.environ.get("BOOKING_PROVISION_SECRET", "").encode()
ORIGIN = os.environ.get("BOOKING_ORIGIN", "http://booking-service:8005")
MAX_AGE, MAX_BODY = 120, 16384

def log(text): print(f"booking: {text}", flush=True)

def key_of(uid):
    return f"{uid}:{hmac.new(SECRET, b'key:' + uid.encode(), hashlib.sha256).hexdigest()}"

class Limit:
    """At most `most` of something per address in `seconds`."""
    def __init__(self, most, seconds):
        self.most, self.seconds, self.seen, self.lock = most, seconds, {}, threading.Lock()
    def allows(self, who, now=None):
        now = time.monotonic() if now is None else now
        with self.lock:
            if len(self.seen) > 5000: self.seen = {k: v for k, v in self.seen.items() if now - v[-1] < self.seconds}
            recent = [t for t in self.seen.get(who, []) if now - t < self.seconds]
            if len(recent) >= self.most: return False
            self.seen[who] = [*recent, now]
            return True

VIEWS, TAKES = Limit(60, 60), Limit(8, 3600)

class Handler(BaseHTTPRequestHandler):
    server_version, sys_version = "konbi-booking", ""
    timeout = 30

    def log_message(self, fmt, *args): pass                   # nothing about who looks at whose hours

    def send(self, code, body, kind="application/json", extra=()):
        raw = body.encode() if isinstance(body, str) else json.dumps(body).encode()
        self.send_response(code)
        for name, value in (("Content-Type", kind), ("Content-Length", str(len(raw))), ("Cache-Control", "no-store"),
                            ("X-Content-Type-Options", "nosniff"), *extra):
            self.send_header(name, value)
        self.end_headers(); self.wfile.write(raw)

    def body(self):
        try: n = int(self.headers.get("Content-Length") or 0)
        except ValueError: n = -1
        return self.rfile.read(n) if 0 <= n <= MAX_BODY else None

    def do_GET(self):
        if self.path == "/healthz": return self.send(200, {"ok": True})
        self.send(404, {"error": "not found"})

class Provision(Handler):
    def do_POST(self):
        body = self.body()
        if self.path != "/provision" or body is None: return self.send(404, {"error": "not found"})
        if len(SECRET) < 32: return self.send(503, {"error": "not configured"})
        want = hmac.new(SECRET, body, hashlib.sha256).hexdigest()
        if not hmac.compare_digest(want.encode(), self.headers.get("X-Provision-Signature", "").encode()):
            return self.send(401, {"error": "bad signature"})
        try:
            request = json.loads(body)
            if abs(time.time() - float(request["ts"])) > MAX_AGE: return self.send(401, {"error": "stale"})
            if (request.get("pluginId"), request.get("credentialId")) != ("booking", "service"): return self.send(404, {"error": "unknown credential"})
            person = directory.signed_in(request.get("username"))
            if not person: return self.send(403, {"error": "no access"})
            self.send(200, {"secret": key_of(person.uid), "origin": ORIGIN, "username": person.uid})
        except Exception as e:
            log(f"provision: {type(e).__name__}: {str(e)[:200]}"); self.send(502, {"error": "upstream"})

class Api(Handler):
    def do_POST(self):
        body = self.body()
        if self.path != "/api" or body is None: return self.send(404, {"error": "not found"})
        key = self.headers.get("Authorization", "").removeprefix("Bearer ")
        uid = key.partition(":")[0]
        if len(SECRET) < 32 or not hmac.compare_digest(key.encode(), key_of(uid).encode()): return self.send(401, {"error": "bad key"})
        try:
            person = directory.lookup(uid)
            if not person: return self.send(403, {"error": "no access"})
            request = json.loads(body)
            op = request.get("op")
            booking.owner(person, request)
            if op == "join": return self.send(200, booking.join(person, str(request.get("token"))))
            if op == "save": booking.save_types(person, request.get("types"))
            elif op == "renew": booking.renew(person)
            elif op == "cancel": booking.cancel(str(request.get("token")), uid=person.uid)
            elif op != "view": return self.send(400, {"error": "bad request"})
            self.send(200, booking.view(person, datetime.now(slots.UTC)))
        except slots.Bad as e: self.send(400, {"error": f"invalid {e}"})
        except booking.Refused as e: self.send(404, {"error": e.code})
        except Exception as e:
            log(f"api: {type(e).__name__}: {str(e)[:200]}"); self.send(502, {"error": "upstream"})

PATH = re.compile(r"^/rdv/([a-z0-9-]{1,40})(?:/([a-z0-9]{6,12}))?/?$")
CANCEL = re.compile(r"^/rdv/c/([A-Za-z0-9_-]{20,64})$")

class Public(Handler):
    def lang(self):
        for part in self.headers.get("Accept-Language", "").split(","):
            code = part.strip()[:2].lower()
            if code in pages.TEXT: return code
        return "en"

    def html(self, code, body):
        self.send(code, body, "text/html; charset=utf-8", (
            ("Content-Security-Policy", "default-src 'none'; style-src 'unsafe-inline'; img-src 'self'; form-action 'self'; base-uri 'none'; frame-ancestors 'none'"),
            ("Referrer-Policy", "no-referrer"), ("X-Robots-Tag", "noindex")))

    def who(self):                                            # Caddy's: the visitor's address
        return self.headers.get("X-Forwarded-For", self.client_address[0]).split(",")[-1].strip()

    def do_GET(self):
        if self.path == "/healthz": return self.send(200, {"ok": True})
        self.answer(None)

    def do_POST(self):
        body = self.body()
        if body is None: return self.html(400, pages.message(self.lang(), "broken"))
        self.answer({k: v[0] for k, v in parse_qs(body.decode("utf-8", "replace"), keep_blank_values=True).items()})

    def answer(self, form):
        lang = self.lang()
        url = urlsplit(self.path)
        query = {k: v[0] for k, v in parse_qs(url.query).items()}
        try:
            if not VIEWS.allows(self.who()): return self.html(429, pages.message(lang, "slow"))
            if found := CANCEL.match(url.path): return self.appointment(found[1], form, query, lang)
            found = PATH.match(url.path)
            person = found and booking.public(found[1])
            if not person or not directory.lookup(person[0]): return self.html(404, pages.message(lang, "missing"))
            self.book(found[1], found[2], *person, form, query, lang)
        except Exception as e:
            log(f"public: {type(e).__name__}: {str(e)[:200]}"); self.html(502, pages.message(lang, "broken"))

    def book(self, handle, ident, uid, entry, form, query, lang):
        kind = next((k for k in entry["types"] if k["id"] == ident), None)
        if not ident:
            if form is None and len(entry["types"]) != 1: return self.html(200, pages.types(lang, handle, entry))
            kind = entry["types"][0] if form is None else None
        if not kind: return self.html(404, pages.message(lang, "missing"))
        now = datetime.now(slots.UTC)
        at, problem = (form or query).get("at"), ""
        if form is not None:
            if form.get("website"): return self.html(200, pages.message(lang, "done"))        # a robot filled the hidden field
            if not TAKES.allows(self.who()): return self.html(429, pages.message(lang, "slow"))
            try:
                booked = booking.take(uid, entry, kind, at, form.get("name"), form.get("email"), form.get("note"), lang, now)
                return self.send(303, "", "text/plain", (("Location", f"/rdv/c/{booked['token']}?new=1"),))
            except booking.Refused as e:
                problem = {"name": "name.bad", "email": "email.bad"}.get(e.code, e.code)
        starts = booking.offered(entry, kind, now)
        start = next((s for s in starts if str(int(s.timestamp())) == at), None)
        if start: return self.html(200, pages.form(lang, handle, entry, kind, start, form, problem))
        self.html(200, pages.times(lang, handle, entry, kind, starts, problem or ("taken" if at else "")))

    def appointment(self, token, form, query, lang):
        if form is not None:
            try: booking.cancel(token)
            except booking.Refused: return self.html(404, pages.message(lang, "missing"))
            return self.html(200, pages.message(lang, "cancelled"))
        booked, entry = booking.by_token(token)
        if not booked or not entry: return self.html(404, pages.message(lang, "missing"))
        self.html(200, pages.appointment(lang, entry, booked, new="new" in query))

def main():
    servers = [ThreadingHTTPServer(("0.0.0.0", port), handler) for port, handler in ((8003, Provision), (8005, Api), (8006, Public))]
    for server in servers[1:]: threading.Thread(target=server.serve_forever, daemon=True).start()
    log("ready")
    servers[0].serve_forever()

if __name__ == "__main__": main()
