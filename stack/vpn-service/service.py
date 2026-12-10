"""vpn-service: between Bulwark's plugin proxy and WG Portal (README, "VPN").

Port 8000, internal network only: the VPN app's requests. The proxy adds the person's konbi
key (Authorization). A person sees, adds and removes their own devices; members of the
administrators' group also see and remove everyone's. WG Portal's API token stays here.

Port 8001: POST /provision, which Bulwark calls (signed with VPN_PROVISION_SECRET) to get a
person's konbi key. It isn't among the proxy's allowed addresses, so no plugin reaches it.

It also creates the WireGuard interface, and keeps the address and DNS given to new devices.
Who leaves the member group is cut off by WG Portal itself (vpn/config.yaml). A device's
configuration holds its private key: it is passed on and never logged.
"""
import base64, hashlib, hmac, json, os, re, secrets, threading, time, unicodedata, urllib.error, urllib.parse, urllib.request
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer

MAX_BODY = 4096
MAX_AGE = 120                  # of a provisioning request, seconds
MEMBER_CACHE = 30              # seconds
MAX_DEVICES = 10               # a person's
NETWORKS = ["10.13.13.0/24", "fd0d:1313::/64"]
INTERFACE = "wg0"


class Refused(Exception):
    def __init__(self, code, error):
        super().__init__(error)
        self.code, self.error = code, error


def device_name(value):
    """A name that is safe in a configuration file's comment: one line, printable."""
    if not isinstance(value, str): raise Refused(400, "bad name")
    name = " ".join("".join(c for c in value if not unicodedata.category(c).startswith("C")).split())
    if not 1 <= len(name) <= 40: raise Refused(400, "bad name")
    return name


def public_id(identifier):
    """WG Portal names a device by its public key, which doesn't go in a URL."""
    return base64.urlsafe_b64encode(identifier.encode()).decode().rstrip("=")


def when(value):
    """A time WG Portal gave, or None for "never"."""
    return value if isinstance(value, str) and not value.startswith("0001-") else None


class Portal:
    """WG Portal's API (v1)."""
    def __init__(self, url, token, user="admin@wgportal.local"):
        self.url = url.rstrip("/") + "/api/v1"
        self.auth = "Basic " + base64.b64encode(f"{user}:{token}".encode()).decode()

    def call(self, method, path, body=None, raw=False, missing=None):
        req = urllib.request.Request(self.url + path, method=method, data=None if body is None else json.dumps(body).encode(),
                                     headers={"Authorization": self.auth, "Content-Type": "application/json"})
        try:
            with urllib.request.urlopen(req, timeout=20) as r: data = r.read()
        except urllib.error.HTTPError as e:
            if e.code == 404 and missing is not None: return missing
            raise RuntimeError(f"portal {method} {path.split('?')[0].split('/by-')[0]}: {e.code}") from None
        if raw: return data
        return json.loads(data) if data else None

    def devices(self, person): return self.call("GET", "/peer/by-user/" + urllib.parse.quote(person, safe=""), missing=[]) or []
    def everyone(self): return self.call("GET", "/peer/by-interface/" + INTERFACE, missing=[]) or []
    def metrics(self, person):
        found = self.call("GET", "/metrics/by-user/" + urllib.parse.quote(person, safe=""), missing={}) or {}
        return {m["PeerIdentifier"]: m for m in found.get("PeerMetrics") or []}
    def known(self, person): return self.call("GET", "/user/by-id/" + urllib.parse.quote(person, safe=""), missing=False)
    def add(self, person, name):
        return self.call("POST", "/provisioning/new-peer", {"InterfaceIdentifier": INTERFACE, "UserIdentifier": person, "DisplayName": name})
    def delete(self, identifier): self.call("DELETE", "/peer/by-id/" + urllib.parse.quote(identifier, safe=""))
    def config(self, identifier): return self.call("GET", "/provisioning/data/peer-config?PeerId=" + urllib.parse.quote(identifier, safe=""), raw=True).decode()
    def qr(self, identifier): return self.call("GET", "/provisioning/data/peer-qr?PeerId=" + urllib.parse.quote(identifier, safe=""), raw=True)

    def ensure_interface(self, endpoint, dns):
        """Create wg0 the first time; later, only keep what new devices are given."""
        wanted = {"PeerDefEndpoint": endpoint, "PeerDefDns": dns, "PeerDefNetwork": NETWORKS,
                  "PeerDefAllowedIPs": ["0.0.0.0/0", "::/0"], "PeerDefPersistentKeepalive": 25, "PeerDefMtu": 1380, "Mtu": 1380}
        found = next((i for i in self.call("GET", "/interface/all") or [] if i["Identifier"] == INTERFACE), None)
        if found and all(found.get(k) == v for k, v in wanted.items()): return
        interface = found or self.call("GET", "/interface/prepare")
        interface.update(wanted)
        if not found:
            interface.update(Identifier=INTERFACE, DisplayName="VPN", Mode="server", ListenPort=51820,
                             Addresses=["10.13.13.1/24", "fd0d:1313::1/64"])
        for key in ("EnabledPeers", "TotalPeers", "Filename"): interface.pop(key, None)
        self.call("PUT" if found else "POST", f"/interface/by-id/{INTERFACE}" if found else "/interface/new", interface)


class State:
    """keys: person → hash of their konbi key."""
    def __init__(self, path):
        self.path, self.lock = path, threading.RLock()
        try:
            with open(path) as f: self.data = json.load(f)
        except FileNotFoundError:
            self.data = {}
        self.data.setdefault("keys", {})

    def issue(self, person):
        key = "kn_" + secrets.token_urlsafe(32)
        with self.lock:
            self.data["keys"][person] = hashlib.sha256(key.encode()).hexdigest()
            tmp = self.path + ".new"
            with open(os.open(tmp, os.O_WRONLY | os.O_CREAT | os.O_TRUNC, 0o600), "w") as f: json.dump(self.data, f)
            os.replace(tmp, self.path)
        return key

    def person_of(self, key):
        want = hashlib.sha256(key.encode()).hexdigest()
        with self.lock:
            return next((p for p, h in self.data["keys"].items() if hmac.compare_digest(h, want)), None)


class Vpn:
    def __init__(self, portal, state, directory):
        """directory: member(person) → {name, admin} or None; by_mail(address) → person."""
        self.portal, self.state, self.directory = portal, state, directory
        self.cache, self.adding = {}, threading.Lock()

    def member(self, person):
        hit = self.cache.get(person)
        if not hit or time.time() - hit[0] > MEMBER_CACHE:
            hit = self.cache[person] = (time.time(), self.directory.member(person))
        if not hit[1]: raise Refused(403, "not a member")
        return hit[1]

    def person_for(self, username):
        name = str(username).strip().lower()
        return self.directory.by_mail(name) if "@" in name else name

    def device(self, peer, metrics):
        seen = metrics.get(peer["Identifier"], {})
        return {"id": public_id(peer["Identifier"]), "name": peer.get("DisplayName") or "?", "disabled": bool(peer.get("Disabled")),
                "lastSeen": when(seen.get("LastHandshake")), "received": seen.get("BytesTransmitted") or 0, "sent": seen.get("BytesReceived") or 0}

    def mine(self, person):
        me = self.member(person)
        metrics = self.portal.metrics(person)
        return {"admin": me["admin"], "max": MAX_DEVICES, "devices": [self.device(p, metrics) for p in self.portal.devices(person)]}

    def everyone(self, person):
        if not self.member(person)["admin"]: raise Refused(403, "administrators only")
        peers = self.portal.everyone()
        metrics = {owner: self.portal.metrics(owner) for owner in {p.get("UserIdentifier") for p in peers} if owner}
        return [{**self.device(p, metrics.get(p.get("UserIdentifier"), {})), "owner": p.get("UserIdentifier") or "?"} for p in peers]

    def find(self, person, wanted, anyones=False):
        """The caller's device with this id; with anyones, an administrator's reach too."""
        peers = self.portal.devices(person)
        if anyones and self.member(person)["admin"]: peers = self.portal.everyone() + peers
        found = next((p for p in peers if public_id(p["Identifier"]) == wanted), None)
        if not found: raise Refused(404, "no such device")
        return found["Identifier"]

    def setup(self, identifier):
        return {"config": self.portal.config(identifier), "qr": base64.b64encode(self.portal.qr(identifier)).decode()}

    def add(self, person, name):
        self.member(person)
        name = device_name(name)
        with self.adding:
            if not self.portal.known(person): raise Refused(409, "not ready yet")   # WG Portal reads the directory every minute
            peers = self.portal.devices(person)
            if len(peers) >= MAX_DEVICES: raise Refused(409, "too many devices")
            if any(p.get("DisplayName") == name for p in peers): raise Refused(409, "name taken")
            peer = self.portal.add(person, name)
        return {"id": public_id(peer["Identifier"]), **self.setup(peer["Identifier"])}


class Base(BaseHTTPRequestHandler):
    server_version = "konbi-vpn"
    sys_version = ""
    timeout = 60

    def log_request(self, code="-", size="-"):
        path = self.path.split("?", 1)[0]
        if path != "/healthz":
            self.log_message("%s %s %s %s", getattr(self, "person", None) or "-", self.command,
                             re.sub(r"/[A-Za-z0-9_-]{40,}", "/:id", path[:120]), getattr(code, "value", code))

    def log_error(self, form, *args):
        self.log_message("bad request")

    def send(self, code, body):
        raw = json.dumps(body).encode()
        self.send_response(code); self.send_header("Content-Type", "application/json")
        self.send_header("Content-Length", str(len(raw))); self.send_header("Cache-Control", "no-store")
        self.end_headers(); self.wfile.write(raw)

    def body(self):
        if self.headers.get("Transfer-Encoding"): raise Refused(411, "length required")
        try: n = int(self.headers.get("Content-Length") or 0)
        except ValueError as e: raise Refused(400, "bad length") from e
        if n < 0 or n > MAX_BODY: raise Refused(413, "too large")
        return self.rfile.read(n)

    def answer(self, work):
        try: work()
        except Refused as e: self.send(e.code, {"error": e.error})
        except BrokenPipeError: pass
        except Exception as e:
            self.log_message("failed: %s %s", type(e).__name__, str(e)[:200] if type(e) is RuntimeError else "")
            self.send(502, {"error": "unavailable"})


def api_handler(vpn):
    class Api(Base):
        def handle_any(self):
            def work():
                self.person = None
                path = self.path.partition("?")[0]
                if self.command == "GET" and path == "/healthz": return self.send(200, {"ok": True})
                key = self.headers.get("Authorization", "")
                self.person = vpn.state.person_of(key[7:]) if key.startswith("Bearer ") else None
                if not self.person: raise Refused(401, "unknown key")     # Bulwark then asks for a new one
                body = self.body()
                one = re.fullmatch(r"/devices/([A-Za-z0-9_-]{1,100})", path)
                if self.command == "GET" and path == "/me": return self.send(200, vpn.mine(self.person))
                if self.command == "GET" and path == "/all": return self.send(200, {"devices": vpn.everyone(self.person)})
                if self.command == "GET" and one: return self.send(200, vpn.setup(vpn.find(self.person, one[1])))
                if self.command == "DELETE" and one:
                    vpn.portal.delete(vpn.find(self.person, one[1], anyones=True))
                    return self.send(200, {"ok": True})
                if self.command == "POST" and path == "/devices":
                    try: name = json.loads(body)["name"]
                    except (ValueError, KeyError, TypeError) as e: raise Refused(400, "bad request") from e
                    return self.send(200, vpn.add(self.person, name))
                raise Refused(404, "not found")
            self.answer(work)
        do_GET = do_POST = do_DELETE = handle_any
    return Api


def provision_handler(vpn, secret, origin):
    class Provision(Base):
        def do_GET(self):
            self.send(200 if self.path == "/healthz" else 404, {"ok": self.path == "/healthz"})

        def do_POST(self):
            def work():
                self.person = None
                if self.path != "/provision": raise Refused(404, "not found")
                body = self.body()
                want = hmac.new(secret, body, hashlib.sha256).hexdigest()
                if not hmac.compare_digest(want, self.headers.get("X-Provision-Signature", "")): raise Refused(401, "bad signature")
                try:
                    req = json.loads(body)
                    fresh = abs(time.time() - float(req["ts"])) <= MAX_AGE
                    kind = f"{req['pluginId']}/{req['credentialId']}"
                    username = str(req["username"])
                except (ValueError, KeyError, TypeError) as e: raise Refused(400, "bad request") from e
                if not fresh: raise Refused(401, "stale")
                if kind != "vpn/service": raise Refused(404, "unknown credential")
                person = vpn.person_for(username)
                if not re.fullmatch(r"[a-z0-9._-]{2,64}", person): raise Refused(403, "no access")
                vpn.member(person)
                self.person = person
                self.send(200, {"secret": vpn.state.issue(person), "origin": origin, "username": person})
            self.answer(work)
    return Provision


class Directory:
    """LLDAP, read only."""
    def __init__(self):
        from ldap3 import Server
        self.base = os.environ["LDAP_BASE_DN"]
        self.bind = (os.environ["LDAP_BIND_DN"], os.environ["LDAP_BIND_PASSWORD"])
        group = lambda name: f"cn={name},ou=groups,{self.base}".lower()
        self.group = group(os.environ.get("VPN_GROUP", "konbi"))
        self.admins = group(os.environ.get("VPN_ADMIN_GROUP", "lldap_admin"))
        self.server = Server(os.environ.get("LDAP_URL", "ldap://lldap:3890"))

    def _search(self, query):
        from ldap3 import Connection, SUBTREE
        with Connection(self.server, *self.bind, auto_bind=True, receive_timeout=15) as c:
            c.search(f"ou=people,{self.base}", query, SUBTREE, attributes=["uid", "memberOf"])
            return [(str(e.uid), [str(g).lower() for g in (e.memberOf.values if "memberOf" in e else [])]) for e in c.entries]

    def member(self, person):
        from ldap3.utils.conv import escape_filter_chars
        for _, groups in self._search(f"(uid={escape_filter_chars(person)})"):
            if self.group in groups: return {"admin": self.admins in groups}
        return None

    def by_mail(self, address):
        from ldap3.utils.conv import escape_filter_chars
        found = self._search(f"(mail={escape_filter_chars(address)})")
        return found[0][0] if len(found) == 1 else ""


def prepare(portal, endpoint, dns):
    """The interface, as soon as WG Portal answers; checked again every hour."""
    while True:
        try:
            portal.ensure_interface(endpoint, dns)
            time.sleep(3600)
        except Exception as e:
            print(f"vpn: interface not ready: {type(e).__name__} {str(e)[:200]}", flush=True)
            time.sleep(5)


def main():
    secret = os.environ.get("VPN_PROVISION_SECRET", "").encode()
    token = os.environ.get("VPN_API_TOKEN", "")
    if len(secret) < 32 or len(token) < 32: raise SystemExit("VPN_PROVISION_SECRET and VPN_API_TOKEN (32 characters or more) are required")
    portal = Portal(os.environ.get("PORTAL_URL", "http://wg-portal:8888"), token)
    vpn = Vpn(portal, State(os.path.join(os.environ.get("STATE_DIR", "/state"), "vpn.json")), Directory())
    dns = [d.strip() for d in os.environ.get("VPN_DNS", "9.9.9.9").split(",") if d.strip()]
    threading.Thread(target=prepare, args=(portal, os.environ["VPN_ENDPOINT"], dns), daemon=True).start()
    provision = ThreadingHTTPServer(("0.0.0.0", 8001), provision_handler(vpn, secret, os.environ.get("VPN_ORIGIN", "http://vpn-service:8000")))
    threading.Thread(target=provision.serve_forever, daemon=True).start()
    print("vpn-service: API on 8000, provisioning on 8001", flush=True)
    ThreadingHTTPServer(("0.0.0.0", 8000), api_handler(vpn)).serve_forever()


if __name__ == "__main__":
    main()
