"""vpn-service: between Bulwark's plugin proxy and WG Portal (README, "VPN").

Port 8000, internal network only: the VPN app's requests. The proxy adds the person's konbi
key (Authorization). A person sees, adds and removes their own devices; members of the
administrators' group also see and remove everyone's. WG Portal's API token stays here.

Port 8001: POST /provision, which Bulwark calls (signed with VPN_PROVISION_SECRET) to get a
person's konbi key. It isn't among the proxy's allowed addresses, so no plugin reaches it.

Devices ask AdGuard Home for names. Each person chooses whether it blocks advertising for their
devices; members of the administrators' group keep the list of sites it never blocks. The choices
are given to AdGuard as its clients (a person's devices' addresses, with filtering off).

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
DNS = ["10.13.13.1"]          # the tunnel's own address, where AdGuard Home listens
DOMAIN = re.compile(r"(?=.{4,253}$)(?:[a-z0-9_](?:[a-z0-9_-]{0,61}[a-z0-9_])?\.)+[a-z][a-z0-9-]{1,62}")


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

    def ensure_interface(self, endpoint):
        """Create wg0 the first time; later, only keep what new devices are given."""
        wanted = {"PeerDefEndpoint": endpoint, "PeerDefDns": DNS, "PeerDefNetwork": NETWORKS,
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


def site(value):
    """A domain name, or an address a person pasted, reduced to its domain."""
    if not isinstance(value, str): raise Refused(400, "bad domain")
    name = value.strip().lower().split("://")[-1].split("/")[0].rstrip(".")
    try: name = name.encode("idna").decode()
    except UnicodeError as e: raise Refused(400, "bad domain") from e
    if not DOMAIN.fullmatch(name): raise Refused(400, "bad domain")
    return name


class AdGuard:
    """AdGuard Home's API. Its clients and its own rules are this service's alone."""
    def __init__(self, url, password, upstream, user="konbi"):
        self.url, self.user, self.password, self.upstream = url.rstrip("/"), user, password, upstream
        self.auth = "Basic " + base64.b64encode(f"{user}:{password}".encode()).decode()

    def call(self, method, path, body=None, gone=()):
        req = urllib.request.Request(self.url + "/control" + path, method=method, data=None if body is None else json.dumps(body).encode(),
                                     headers={"Authorization": self.auth, "Content-Type": "application/json"})
        try:
            with urllib.request.urlopen(req, timeout=20) as r: data = r.read()
        except urllib.error.HTTPError as e:
            if e.code in gone: return None
            raise RuntimeError(f"adguard {method} {path}: {e.code}") from None
        return json.loads(data) if data[:1] in (b"{", b"[") else None

    def ensure(self):
        """Set it up the first time; then keep what matters here: its resolver, no log of queries."""
        self.call("POST", "/install/configure", {"web": {"ip": "0.0.0.0", "port": 3000}, "dns": {"ip": "0.0.0.0", "port": 53},
                                                  "username": self.user, "password": self.password}, gone=(403, 404))
        self.call("POST", "/dns_config", {"upstream_dns": self.upstream, "ratelimit": 0})
        self.call("PUT", "/querylog/config/update", {"enabled": False, "interval": 86400000, "anonymize_client_ip": True, "ignored": []})
        self.call("PUT", "/stats/config/update", {"enabled": True, "interval": 86400000, "ignored": []})

    def set_unfiltered(self, wanted):
        """wanted: person → their devices' addresses, for those who turned blocking off."""
        have = {c["name"]: c for c in (self.call("GET", "/clients") or {}).get("clients") or []}
        same = lambda c, ids: sorted(c["ids"]) == ids and not c["filtering_enabled"] and not c["use_global_settings"]
        stale = [name for name, c in have.items() if name not in wanted or not same(c, wanted[name])]
        for name in stale: self.call("POST", "/clients/delete", {"name": name})     # first: an address moves between people
        for name, ids in wanted.items():
            if name not in have or name in stale:
                self.call("POST", "/clients/add", {"name": name, "ids": ids, "use_global_settings": False, "filtering_enabled": False,
                                                   "safebrowsing_enabled": False, "parental_enabled": False,
                                                   "use_global_blocked_services": True, "tags": []})

    def counts(self):
        found = self.call("GET", "/stats")
        return {"queries": found["num_dns_queries"], "blocked": found["num_blocked_filtering"]}

    def allowed(self):
        rules = (self.call("GET", "/filtering/status") or {}).get("user_rules") or []
        return sorted(r[4:-1] for r in rules if r.startswith("@@||") and r.endswith("^"))

    def allow(self, domains): self.call("POST", "/filtering/set_rules", {"rules": [f"@@||{d}^" for d in sorted(set(domains))]})


class State:
    """keys: person → hash of their konbi key; unfiltered: those who turned ad blocking off."""
    def __init__(self, path):
        self.path, self.lock = path, threading.RLock()
        try:
            with open(path) as f: self.data = json.load(f)
        except FileNotFoundError:
            self.data = {}
        self.data.setdefault("keys", {})
        self.data.setdefault("unfiltered", [])

    def issue(self, person):
        key = "kn_" + secrets.token_urlsafe(32)
        with self.lock:
            self.data["keys"][person] = hashlib.sha256(key.encode()).hexdigest()
            self.save()
        return key

    def save(self):
        tmp = self.path + ".new"
        with open(os.open(tmp, os.O_WRONLY | os.O_CREAT | os.O_TRUNC, 0o600), "w") as f: json.dump(self.data, f)
        os.replace(tmp, self.path)

    def filtered(self, person): return person not in self.data["unfiltered"]

    def filter(self, person, on):
        with self.lock:
            others = [p for p in self.data["unfiltered"] if p != person]
            self.data["unfiltered"] = others if on else others + [person]
            self.save()

    def person_of(self, key):
        want = hashlib.sha256(key.encode()).hexdigest()
        with self.lock:
            return next((p for p, h in self.data["keys"].items() if hmac.compare_digest(h, want)), None)


class Vpn:
    def __init__(self, portal, state, directory, adguard):
        """directory: member(person) → {name, admin} or None; by_mail(address) → person."""
        self.portal, self.state, self.directory, self.adguard = portal, state, directory, adguard
        self.syncing = threading.Lock()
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
        return {"admin": me["admin"], "max": MAX_DEVICES, "devices": [self.device(p, metrics) for p in self.portal.devices(person)],
                "adblock": self.adblock(person, me["admin"])}

    def adblock(self, person, admin):
        """None when AdGuard doesn't answer: the devices are still shown."""
        try:
            found = {"on": self.state.filtered(person), **self.adguard.counts()}
            if admin: found["allowed"] = self.adguard.allowed()
            return found
        except Exception as e:
            print(f"vpn: adguard: {type(e).__name__} {str(e)[:200]}", flush=True)
            return None

    def sync(self):
        """Give AdGuard the addresses of the devices of those who turned blocking off."""
        with self.syncing:
            wanted = {}
            for peer in self.portal.everyone():
                owner = peer.get("UserIdentifier")
                if owner and not self.state.filtered(owner):
                    wanted.setdefault(owner, []).extend(a.split("/")[0] for a in peer.get("Addresses") or [])
            self.adguard.set_unfiltered({owner: sorted(ids) for owner, ids in wanted.items()})

    def sync_soon(self):
        """After a change to the devices; the minute's round repeats it if this one fails."""
        try: self.sync()
        except Exception as e: print(f"vpn: adguard: {type(e).__name__} {str(e)[:200]}", flush=True)

    def choose(self, person, on):
        self.member(person)
        if not isinstance(on, bool): raise Refused(400, "bad request")
        self.state.filter(person, on)
        self.sync()

    def allow(self, person, domain, keep=True):
        if not self.member(person)["admin"]: raise Refused(403, "administrators only")
        name = site(domain)
        with self.syncing:
            others = [d for d in self.adguard.allowed() if d != name]
            self.adguard.allow(others + [name] if keep else others)

    def remove(self, person, wanted):
        self.portal.delete(self.find(person, wanted, anyones=True))
        self.sync_soon()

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
        self.sync_soon()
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
                    vpn.remove(self.person, one[1])
                    return self.send(200, {"ok": True})
                def field(name):
                    try: return json.loads(body)[name]
                    except (ValueError, KeyError, TypeError) as e: raise Refused(400, "bad request") from e
                if self.command == "POST" and path == "/devices": return self.send(200, vpn.add(self.person, field("name")))
                if self.command == "PUT" and path == "/adblock":
                    vpn.choose(self.person, field("on"))
                    return self.send(200, {"ok": True})
                if self.command == "POST" and path == "/allowed":
                    vpn.allow(self.person, field("domain"))
                    return self.send(200, {"ok": True})
                site_path = re.fullmatch(r"/allowed/([A-Za-z0-9._-]{4,253})", path)
                if self.command == "DELETE" and site_path:
                    vpn.allow(self.person, site_path[1], keep=False)
                    return self.send(200, {"ok": True})
                raise Refused(404, "not found")
            self.answer(work)
        do_GET = do_POST = do_PUT = do_DELETE = handle_any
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


def prepare(vpn, endpoint):
    """The interface and AdGuard, as soon as they answer, checked again every hour; every minute,
    AdGuard's clients (a device removed by WG Portal itself, or a restart)."""
    due = 0
    while True:
        try:
            if time.time() >= due:
                vpn.portal.ensure_interface(endpoint)
                vpn.adguard.ensure()
                due = time.time() + 3600
            vpn.sync()
            time.sleep(60)
        except Exception as e:
            print(f"vpn: not ready: {type(e).__name__} {str(e)[:200]}", flush=True)
            time.sleep(5)


def main():
    secret = os.environ.get("VPN_PROVISION_SECRET", "").encode()
    token = os.environ.get("VPN_API_TOKEN", "")
    if len(secret) < 32 or len(token) < 32: raise SystemExit("VPN_PROVISION_SECRET and VPN_API_TOKEN (32 characters or more) are required")
    portal = Portal(os.environ.get("PORTAL_URL", "http://wg-portal:8888"), token)
    password = os.environ.get("VPN_ADBLOCK_PASSWORD", "")
    if len(password) < 32: raise SystemExit("VPN_ADBLOCK_PASSWORD (32 characters or more) is required")
    upstream = [d.strip() for d in os.environ.get("VPN_DNS", "172.17.0.1").split(",") if d.strip()]
    adguard = AdGuard(os.environ.get("ADGUARD_URL", "http://wg-portal:3000"), password, upstream)
    vpn = Vpn(portal, State(os.path.join(os.environ.get("STATE_DIR", "/state"), "vpn.json")), Directory(), adguard)
    threading.Thread(target=prepare, args=(vpn, os.environ["VPN_ENDPOINT"]), daemon=True).start()
    provision = ThreadingHTTPServer(("0.0.0.0", 8001), provision_handler(vpn, secret, os.environ.get("VPN_ORIGIN", "http://vpn-service:8000")))
    threading.Thread(target=provision.serve_forever, daemon=True).start()
    print("vpn-service: API on 8000, provisioning on 8001", flush=True)
    ThreadingHTTPServer(("0.0.0.0", 8000), api_handler(vpn)).serve_forever()


if __name__ == "__main__":
    main()
