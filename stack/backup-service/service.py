"""backup-service: between Bulwark's plugin proxy and Zerobyte (README, "Backups").

Port 8000, internal network only: the Backups app's requests, for members of the
administrators' group only. Zerobyte has no public page; its password stays here.
Port 8001: POST /provision, which Bulwark calls (signed with BACKUP_PROVISION_SECRET).

What is backed up is the stack's nightly export (BACKUP.md, scripts/backup.sh), mounted
read only in Zerobyte at /export: the same files a backup server fetches over SFTP. One
destination (SFTP or S3) and one schedule. Nothing here deletes a backup: Zerobyte's
retention does, and replacing the destination leaves the old one's data where it is.
"""
import base64, hashlib, hmac, http.cookiejar, json, os, re, secrets, socket, threading, time, urllib.error, urllib.parse, urllib.request
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer

MAX_BODY = 32 * 1024
MAX_FILE = 25 * 1024 * 1024    # the largest file the app downloads
MAX_AGE = 120                  # of a provisioning request, seconds
SOURCE = "/export"
NAME = "konbi"                 # of the volume, the destination and the schedule
KEEP = {"daily": 7, "weekly": 4, "monthly": 6}
AT = (4, 0)                    # UTC: after the export of 03:00


class Refused(Exception):
    def __init__(self, code, error):
        super().__init__(error)
        self.code, self.error = code, error


def host_name(value):
    name = str(value).strip()
    if not re.fullmatch(r"[A-Za-z0-9._:-]{1,253}", name) or name.startswith("-"): raise Refused(400, "bad host")
    return name


def text(data, name, pattern=r"[^\x00-\x1f]{1,512}", optional=False):
    value = data.get(name)
    if optional and value in (None, ""): return None
    if not isinstance(value, str) or not re.fullmatch(pattern, value.strip()): raise Refused(400, f"bad {name}")
    return value.strip()


def number(value, low, high, name):
    if not isinstance(value, int) or isinstance(value, bool) or not low <= value <= high: raise Refused(400, f"bad {name}")
    return value


def inside(path):
    """A path of a backup, within what is backed up."""
    if not isinstance(path, str) or "\x00" in path or ".." in path.split("/") or not (path == SOURCE or path.startswith(SOURCE + "/")):
        raise Refused(400, "bad path")
    return path


class Zerobyte:
    def __init__(self, url, password, email="backups@konbi.invalid", user="konbi"):
        self.url, self.password, self.email, self.user = url.rstrip("/"), password, email, user
        self.jar = http.cookiejar.CookieJar()
        self.open = urllib.request.build_opener(urllib.request.HTTPCookieProcessor(self.jar)).open
        self.lock = threading.Lock()

    def raw(self, method, path, body=None, limit=None, timeout=90):
        """(status, bytes), the session kept in the cookie."""
        req = urllib.request.Request(self.url + path, method=method, data=None if body is None else json.dumps(body).encode(),
                                     headers={"Content-Type": "application/json", "Origin": self.url})
        try:
            with self.open(req, timeout=timeout) as r: return r.status, r.read() if limit is None else r.read(limit + 1)
        except urllib.error.HTTPError as e:
            return e.code, e.read(4000)

    def call(self, method, path, body=None, limit=None):
        status, data = self.raw(method, "/api/v1" + path, body, limit)
        if status == 401:
            self.sign_in()
            status, data = self.raw(method, "/api/v1" + path, body, limit)
        if status >= 300:
            try: said = str(json.loads(data).get("message"))[:300]
            except (ValueError, AttributeError): said = ""
            raise Failed(status, said)
        if limit is not None: return data
        return json.loads(data) if data[:1] in (b"{", b"[") else data.decode(errors="replace")

    def sign_in(self):
        with self.lock:
            status, _ = self.raw("POST", "/api/auth/sign-in/username", {"username": self.user, "password": self.password})
            if status != 200: raise RuntimeError(f"zerobyte sign-in refused: {status}")

    def ensure(self):
        """The one account, sign-up closed, and the volume: what is backed up."""
        status, data = self.raw("GET", "/api/v1/auth/status")
        if status != 200: raise RuntimeError(f"zerobyte not answering: {status}")
        if not json.loads(data)["hasUsers"]:
            status, _ = self.raw("POST", "/api/auth/sign-up/email", {"email": self.email, "password": self.password, "name": self.user, "username": self.user})
            if status != 200: raise RuntimeError(f"zerobyte account: {status}")
        self.sign_in()
        self.call("PUT", "/system/registration-status", {"enabled": False})
        if not self.volume():
            self.call("POST", "/volumes", {"sourceKind": "managed", "name": NAME, "config": {"backend": "directory", "path": SOURCE}})

    def volume(self): return next((v for v in self.call("GET", "/volumes") if v["name"] == NAME), None)
    def repository(self): return next(iter(self.call("GET", "/repositories")), None)
    def schedule(self): return next(iter(self.call("GET", "/backups")), None)


class Failed(RuntimeError):
    """Zerobyte's answer; its words are shown to the administrator, never logged."""
    def __init__(self, status, said):
        super().__init__(f"zerobyte: {status}")
        self.said = said


class State:
    """keys: person → hash of their konbi key; ssh: the key this server offers to an SFTP
    destination; saved: the recovery key has been downloaded."""
    def __init__(self, path):
        self.path, self.lock = path, threading.RLock()
        try:
            with open(path) as f: self.data = json.load(f)
        except FileNotFoundError:
            self.data = {}
        self.data.setdefault("keys", {})

    def save(self):
        tmp = self.path + ".new"
        with open(os.open(tmp, os.O_WRONLY | os.O_CREAT | os.O_TRUNC, 0o600), "w") as f: json.dump(self.data, f)
        os.replace(tmp, self.path)

    def issue(self, person):
        key = "kb_" + secrets.token_urlsafe(32)
        with self.lock:
            self.data["keys"][person] = hashlib.sha256(key.encode()).hexdigest()
            self.save()
        return key

    def person_of(self, key):
        want = hashlib.sha256(key.encode()).hexdigest()
        with self.lock:
            return next((p for p, h in self.data["keys"].items() if hmac.compare_digest(h, want)), None)

    def ssh_key(self):
        """(private in OpenSSH form, public line), made on first use."""
        from cryptography.hazmat.primitives import serialization as s
        from cryptography.hazmat.primitives.asymmetric.ed25519 import Ed25519PrivateKey
        with self.lock:
            if "ssh" not in self.data:
                key = Ed25519PrivateKey.generate()
                self.data["ssh"] = [key.private_bytes(s.Encoding.PEM, s.PrivateFormat.OpenSSH, s.NoEncryption()).decode(),
                                    key.public_key().public_bytes(s.Encoding.OpenSSH, s.PublicFormat.OpenSSH).decode() + " konbi-backups"]
                self.save()
            return self.data["ssh"]


def host_key(host, port):
    """The server's key, for the administrator to check, then pinned."""
    import paramiko
    try:
        with socket.create_connection((host, port), timeout=10) as sock:
            transport = paramiko.Transport(sock)
            try:
                transport.start_client(timeout=10)
                key = transport.get_remote_server_key()
            finally:
                transport.close()
    except (OSError, paramiko.SSHException) as e:
        raise Refused(409, "no answer from that server") from e
    name = host if port == 22 else f"[{host}]:{port}"
    return {"line": f"{name} {key.get_name()} {key.get_base64()}",
            "fingerprint": "SHA256:" + base64.b64encode(hashlib.sha256(key.asbytes()).digest()).decode().rstrip("=")}


class Backups:
    def __init__(self, zb, state, directory, status_file):
        """directory: admin(person) → bool; by_mail(address) → person."""
        self.zb, self.state, self.directory, self.status_file = zb, state, directory, status_file
        self.changing = threading.Lock()

    def admin(self, person):
        if not self.directory.admin(person): raise Refused(403, "administrators only")

    def person_for(self, username):
        name = str(username).strip().lower()
        return self.directory.by_mail(name) if "@" in name else name

    def prepared(self):
        """What scripts/backup.sh last said: "ok <time>" or "failed: <why>"."""
        try:
            with open(self.status_file) as f: line = f.read(300).strip()
        except OSError:
            return None
        return {"ok": line.startswith("ok "), "at": line[3:] if line.startswith("ok ") else None}

    def overview(self):
        repo, schedule = self.zb.repository(), self.zb.schedule()
        out = {"prepared": self.prepared(), "recoverySaved": bool(self.state.data.get("saved")), "destination": None,
               "schedule": None, "snapshots": []}
        if repo:
            config = repo["config"]
            where = (f"{config.get('user')}@{config.get('host')}:{config.get('path')}" if config["backend"] == "sftp"
                     else f"{config.get('endpoint')}/{config.get('bucket')}" if config["backend"] == "s3" else config["backend"])
            out["destination"] = {"kind": config["backend"], "where": where, "healthy": repo.get("status") != "error"}
        if schedule:
            minute, hour = (schedule["cronExpression"].split() + ["0", "4"])[:2]
            keep = schedule.get("retentionPolicy") or {}
            out["schedule"] = {"hour": int(hour), "minute": int(minute), "enabled": schedule["enabled"],
                               "daily": keep.get("keepDaily", 0), "weekly": keep.get("keepWeekly", 0), "monthly": keep.get("keepMonthly", 0)}
            out.update(status=schedule.get("lastBackupStatus"), lastAt=schedule.get("lastBackupAt"),
                       error=(schedule.get("lastBackupError") or "")[:300] or None, nextAt=schedule.get("nextBackupAt") if schedule["enabled"] else None)
        if repo and schedule:
            try:
                found = self.zb.call("GET", f"/repositories/{repo['shortId']}/snapshots?backupId={schedule['shortId']}")
                out["snapshots"] = [{"id": s["short_id"], "time": s["time"], "size": s["size"]} for s in sorted(found, key=lambda s: -s["time"])[:60]]
            except Failed:
                out["destination"]["healthy"] = False
        return out

    def destination(self, data):
        kind = data.get("kind")
        if kind == "sftp":
            line = text(data, "hostKey", r"[^\x00-\x1f]{20,2000}")
            config = {"backend": "sftp", "host": host_name(data.get("host", "")), "port": number(data.get("port"), 1, 65535, "port"),
                      "user": text(data, "user", r"[A-Za-z0-9._@-]{1,64}"), "path": text(data, "path"),
                      "privateKey": self.state.ssh_key()[0], "knownHosts": line, "skipHostKeyCheck": False}
        elif kind == "s3":
            config = {"backend": "s3", "endpoint": text(data, "endpoint", r"https?://[^\s\x00-\x1f]{3,300}"),
                      "bucket": text(data, "bucket", r"[A-Za-z0-9._/-]{1,200}"), "accessKeyId": text(data, "accessKeyId"),
                      "secretAccessKey": text(data, "secretAccessKey")}
        else:
            raise Refused(400, "bad kind")
        with self.changing:
            old, schedule = self.zb.repository(), self.zb.schedule()
            when = self.current(schedule)
            try:                                     # the new one first: a refused one changes nothing
                repo = self.zb.call("POST", "/repositories", {"name": f"{NAME}-{secrets.token_hex(3)}", "config": config})["repository"]
            except Failed as e:
                raise Refused(409, f"destination refused: {e.said}") from e
            if old:                                  # forgotten by Zerobyte; its data stays where it is
                if schedule: self.zb.call("DELETE", f"/backups/{schedule['shortId']}")
                self.zb.call("DELETE", f"/repositories/{old['shortId']}")
            self.make_schedule(repo, when)

    def current(self, schedule):
        if not schedule: return {"hour": AT[0], "minute": AT[1], "enabled": True, **KEEP}
        minute, hour = schedule["cronExpression"].split()[:2]
        keep = schedule.get("retentionPolicy") or {}
        return {"hour": int(hour), "minute": int(minute), "enabled": schedule["enabled"],
                "daily": keep.get("keepDaily", 0), "weekly": keep.get("keepWeekly", 0), "monthly": keep.get("keepMonthly", 0)}

    def settings(self, when):
        return {"enabled": when["enabled"], "cronExpression": f"{when['minute']} {when['hour']} * * *",
                "retentionPolicy": {"keepDaily": when["daily"], "keepWeekly": when["weekly"], "keepMonthly": when["monthly"]}}

    def make_schedule(self, repo, when):
        self.zb.call("POST", "/backups", {"name": NAME, "volumeId": self.zb.volume()["shortId"], "repositoryId": repo["shortId"], **self.settings(when)})

    def change_schedule(self, data):
        when = {"hour": number(data.get("hour"), 0, 23, "hour"), "minute": number(data.get("minute"), 0, 59, "minute"),
                "enabled": bool(data.get("enabled")), "daily": number(data.get("daily"), 1, 90, "daily"),
                "weekly": number(data.get("weekly"), 0, 52, "weekly"), "monthly": number(data.get("monthly"), 0, 60, "monthly")}
        with self.changing:
            schedule, repo = self.zb.schedule(), self.zb.repository()
            if not repo: raise Refused(409, "no destination")
            if not schedule: return self.make_schedule(repo, when)
            self.zb.call("PATCH", f"/backups/{schedule['shortId']}", {"repositoryId": repo["shortId"], **self.settings(when)})

    def run(self):
        schedule = self.zb.schedule()
        if not schedule: raise Refused(409, "no destination")
        prepared = self.prepared()
        if not prepared or not prepared["ok"]: raise Refused(409, "nothing prepared")
        self.zb.call("POST", f"/backups/{schedule['shortId']}/run")

    def _snapshot(self, snapshot):
        repo = self.zb.repository()
        if not repo or not re.fullmatch(r"[0-9a-f]{8,64}", snapshot): raise Refused(404, "no such backup")
        return f"/repositories/{repo['shortId']}/snapshots/{snapshot}"

    def files(self, snapshot, path):
        path = inside(path or SOURCE)
        found = self.zb.call("GET", self._snapshot(snapshot) + "/files?limit=500&path=" + urllib.parse.quote(path, safe=""))
        return {"path": path, "more": bool(found.get("hasMore")),
                "files": sorted(({"name": f["name"], "path": f["path"], "dir": f["type"] == "dir", "size": f.get("size")}
                                 for f in found["files"] if f["path"] != path), key=lambda f: (not f["dir"], f["name"].lower()))}

    def file(self, snapshot, path):
        data = self.zb.call("GET", self._snapshot(snapshot) + "/dump?kind=file&path=" + urllib.parse.quote(inside(path), safe=""), limit=MAX_FILE)
        if len(data) > MAX_FILE: raise Refused(413, "too large")
        return data

    def recovery_key(self):
        key = self.zb.call("POST", "/system/restic-password", {"password": self.zb.password}).strip()
        with self.state.lock:
            self.state.data["saved"] = True
            self.state.save()
        return key


class Base(BaseHTTPRequestHandler):
    server_version = "konbi-backups"
    sys_version = ""
    timeout = 120

    def log_request(self, code="-", size="-"):
        path = self.path.split("?", 1)[0]
        if path != "/healthz": self.log_message("%s %s %s %s", getattr(self, "person", None) or "-", self.command, path[:80], getattr(code, "value", code))

    def log_error(self, form, *args):
        self.log_message("bad request")

    def send(self, code, body, kind="application/json"):
        raw = body if isinstance(body, bytes) else json.dumps(body).encode()
        self.send_response(code); self.send_header("Content-Type", kind)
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
            self.log_message("failed: %s %s", type(e).__name__, str(e)[:200] if isinstance(e, RuntimeError) else "")
            self.send(502, {"error": "unavailable"})


def api_handler(backups):
    class Api(Base):
        def handle_any(self):
            def work():
                self.person = None
                path, _, query = self.path.partition("?")
                if self.command == "GET" and path == "/healthz": return self.send(200, {"ok": True})
                key = self.headers.get("Authorization", "")
                self.person = backups.state.person_of(key[7:]) if key.startswith("Bearer ") else None
                if not self.person: raise Refused(401, "unknown key")
                backups.admin(self.person)
                raw = self.body()
                try: data = json.loads(raw) if raw else {}
                except ValueError as e: raise Refused(400, "bad json") from e
                if not isinstance(data, dict): raise Refused(400, "bad json")
                args = dict(urllib.parse.parse_qsl(query))
                snap = re.fullmatch(r"/snapshots/([0-9a-f]+)/(files|file)", path)
                route = (self.command, path)
                if route == ("GET", "/me"): return self.send(200, backups.overview())
                if route == ("GET", "/ssh-key"): return self.send(200, {"key": backups.state.ssh_key()[1]})
                if route == ("POST", "/host-key"):
                    return self.send(200, host_key(host_name(data.get("host", "")), number(data.get("port"), 1, 65535, "port")))
                if route == ("PUT", "/destination"): backups.destination(data); return self.send(200, {"ok": True})
                if route == ("PUT", "/schedule"): backups.change_schedule(data); return self.send(200, {"ok": True})
                if route == ("POST", "/run"): backups.run(); return self.send(200, {"ok": True})
                if route == ("POST", "/recovery-key"): return self.send(200, {"key": backups.recovery_key()})
                if self.command == "GET" and snap:
                    if snap[2] == "files": return self.send(200, backups.files(snap[1], args.get("path")))
                    return self.send(200, backups.file(snap[1], args.get("path")), "application/octet-stream")
                raise Refused(404, "not found")
            self.answer(work)
        do_GET = do_POST = do_PUT = handle_any
    return Api


def provision_handler(backups, secret, origin):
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
                if kind != "backup/service": raise Refused(404, "unknown credential")
                person = backups.person_for(username)
                if not re.fullmatch(r"[a-z0-9._-]{2,64}", person): raise Refused(403, "no access")
                backups.admin(person)
                self.person = person
                self.send(200, {"secret": backups.state.issue(person), "origin": origin, "username": person})
            self.answer(work)
    return Provision


class Directory:
    """LLDAP, read only."""
    def __init__(self):
        from ldap3 import Server
        self.base = os.environ["LDAP_BASE_DN"]
        self.bind = (os.environ["LDAP_BIND_DN"], os.environ["LDAP_BIND_PASSWORD"])
        self.admins = f"cn={os.environ.get('BACKUP_ADMIN_GROUP', 'lldap_admin')},ou=groups,{self.base}".lower()
        self.server = Server(os.environ.get("LDAP_URL", "ldap://lldap:3890"))

    def _search(self, query):
        from ldap3 import Connection, SUBTREE
        with Connection(self.server, *self.bind, auto_bind=True, receive_timeout=15) as c:
            c.search(f"ou=people,{self.base}", query, SUBTREE, attributes=["uid", "memberOf"])
            return [(str(e.uid), [str(g).lower() for g in (e.memberOf.values if "memberOf" in e else [])]) for e in c.entries]

    def admin(self, person):
        from ldap3.utils.conv import escape_filter_chars
        return any(self.admins in groups for _, groups in self._search(f"(uid={escape_filter_chars(person)})"))

    def by_mail(self, address):
        from ldap3.utils.conv import escape_filter_chars
        found = self._search(f"(mail={escape_filter_chars(address)})")
        return found[0][0] if len(found) == 1 else ""


def prepare(zb):
    """Zerobyte's account and volume, as soon as it answers; checked again every hour."""
    while True:
        try:
            zb.ensure()
            time.sleep(3600)
        except Exception as e:
            print(f"backups: zerobyte not ready: {type(e).__name__} {str(e)[:200]}", flush=True)
            time.sleep(5)


def main():
    secret = os.environ.get("BACKUP_PROVISION_SECRET", "").encode()
    password = os.environ.get("BACKUP_ZEROBYTE_PASSWORD", "")
    if len(secret) < 32 or len(password) < 32: raise SystemExit("BACKUP_PROVISION_SECRET and BACKUP_ZEROBYTE_PASSWORD (32 characters or more) are required")
    zb = Zerobyte(os.environ.get("ZEROBYTE_URL", "http://zerobyte:4096"), password)
    backups = Backups(zb, State(os.path.join(os.environ.get("STATE_DIR", "/state"), "backups.json")), Directory(),
                      os.environ.get("EXPORT_STATUS", "/export-status/STATUS"))
    threading.Thread(target=prepare, args=(zb,), daemon=True).start()
    provision = ThreadingHTTPServer(("0.0.0.0", 8001), provision_handler(backups, secret, os.environ.get("BACKUP_ORIGIN", "http://backup-service:8000")))
    threading.Thread(target=provision.serve_forever, daemon=True).start()
    print("backup-service: API on 8000, provisioning on 8001", flush=True)
    ThreadingHTTPServer(("0.0.0.0", 8000), api_handler(backups)).serve_forever()


if __name__ == "__main__":
    main()
