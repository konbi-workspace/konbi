"""backup-service: between Bulwark's plugin proxy and Zerobyte (README, "Backups").

Port 8000, internal network only: the Backups app's requests. Each person with a mail account has
their own backup (mail, Drive, Photos, contacts, calendars) to their own destination, with
their own password and SSH key, and sees only that. Members of the administrators' group
also have the whole server's.
Port 8001: POST /provision, which Bulwark calls (signed with BACKUP_PROVISION_SECRET).

Zerobyte has no public page; its password stays here. It runs only when used: each call first
touches /wake/want, and the switch starts it if needed (wiki decision 298); calls wait for it. It reads /export, read only: the
stack's nightly export (BACKUP.md), the Drive and Photos files, and what export.py writes
under /export/people. A "scope" is one backup: "p-<person>" or "server". This service runs
them, one at a time, when they are due. Nothing here deletes a backup: Zerobyte's retention
does, and replacing a destination leaves the old one's data where it is.
"""
import base64, hashlib, hmac, http.cookiejar, ipaddress, json, os, queue, re, secrets, shutil, socket, threading, time
import urllib.error, urllib.parse, urllib.request
from datetime import datetime, timedelta, timezone
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer

import chatsignal
import export
import notify as mails

MAX_BODY = 32 * 1024
MAX_FILE = 25 * 1024 * 1024    # the largest file the app downloads
MAX_AGE = 120                  # of a provisioning request, seconds
SOURCE = "/export"
VOLUME = "konbi"
KEEP = {"daily": 7, "weekly": 4, "monthly": 6}
SERVER_PATHS = ["/ram", "/stalwart", "/files"]
WAKE = os.environ.get("ZEROBYTE_WAKE", "/wake/want")
STARTING = 120                 # seconds to wait for Zerobyte to start before giving up


class Refused(Exception):
    def __init__(self, code, error):
        super().__init__(error)
        self.code, self.error = code, error


class Failed(RuntimeError):
    """Zerobyte's answer; its words are shown to who asked, never logged."""
    def __init__(self, status, said):
        super().__init__(f"zerobyte: {status}")
        self.said = said


def host_name(value):
    name = str(value).strip()
    if not re.fullmatch(r"[A-Za-z0-9._:-]{1,253}", name) or name.startswith("-"): raise Refused(400, "bad host")
    return name


def text(data, name, pattern=r"[^\x00-\x1f]{1,512}"):
    value = data.get(name)
    if not isinstance(value, str) or not re.fullmatch(pattern, value.strip()): raise Refused(400, f"bad {name}")
    return value.strip()


def number(value, low, high, name):
    if not isinstance(value, int) or isinstance(value, bool) or not low <= value <= high: raise Refused(400, f"bad {name}")
    return value


def resolve(host, any_address, allowed=()):
    """The address to connect to. People other than administrators may only name a server on the
    Internet: a destination must not become a way into the server's own networks."""
    try:
        found = [a[4][0] for a in socket.getaddrinfo(host, None, type=socket.SOCK_STREAM)]
    except (OSError, UnicodeError) as e:
        raise Refused(409, "no answer from that server") from e
    if not any_address and host.lower() not in allowed and not all(ipaddress.ip_address(a.split("%")[0]).is_global for a in found):
        raise Refused(403, "private address")
    return sorted(found, key=lambda a: ":" in a)[0]


def inside(path):
    """A path as the app names it: "/" or "/<part>/…", without "..". """
    path = path or "/"
    if not isinstance(path, str) or not path.startswith("/") or "\x00" in path or ".." in path.split("/"): raise Refused(400, "bad path")
    return path.rstrip("/") or "/"


class Zerobyte:
    def __init__(self, url, password, email="backups@konbi.invalid", user="konbi"):
        self.url, self.password, self.email, self.user = url.rstrip("/"), password, email, user
        self.jar = http.cookiejar.CookieJar()
        self.open = urllib.request.build_opener(urllib.request.HTTPCookieProcessor(self.jar)).open
        self.lock = threading.Lock()

    @staticmethod
    def wake():
        """Note that Zerobyte is wanted now (the switch starts it, and keeps it while noted)."""
        try:
            with open(WAKE, "a"): pass
            os.utime(WAKE)
        except OSError:
            pass

    def raw(self, method, path, body=None, limit=None, timeout=90, wait=time.sleep):
        """(status, bytes), the session kept in the cookie. Stopped or starting: waits for it."""
        data = None if body is None else json.dumps(body).encode()
        until = time.monotonic() + STARTING
        while True:
            self.wake()
            req = urllib.request.Request(self.url + path, method=method, data=data,
                                         headers={"Content-Type": "application/json", "Origin": self.url})
            try:
                with self.open(req, timeout=timeout) as r: return r.status, r.read() if limit is None else r.read(limit + 1)
            except urllib.error.HTTPError as e:
                if e.code in (502, 503) and time.monotonic() < until: wait(1); continue
                return e.code, e.read(4000)
            except (urllib.error.URLError, ConnectionError) as e:   # not running yet: its name or port isn't there
                if time.monotonic() >= until: raise
                wait(1)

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
            self.call("POST", "/volumes", {"sourceKind": "managed", "name": VOLUME, "config": {"backend": "directory", "path": SOURCE}})

    def volume(self): return next((v for v in self.call("GET", "/volumes") if v["name"] == VOLUME), None)

    def has(self, path):
        """Whether the volume holds the folder `path` (asked of Zerobyte: nothing else is mounted here)."""
        try:
            self.call("GET", f"/volumes/{self.volume()['shortId']}/files?limit=1&path=" + urllib.parse.quote(path, safe=""))
            return True
        except Failed:
            return False


class State:
    """keys: person → hash of their konbi key; scopes: per backup, its password (the recovery key),
    its SSH key, its Zerobyte ids, its schedule and what happened last."""
    def __init__(self, path):
        self.path, self.lock = path, threading.RLock()
        try:
            with open(path) as f: self.data = json.load(f)
        except FileNotFoundError:
            self.data = {}
        self.data.setdefault("keys", {})
        self.data.setdefault("scopes", {})

    def save(self):
        with self.lock:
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

    def scope(self, name):
        with self.lock:
            if name not in self.data["scopes"]:
                self.data["scopes"][name] = {"password": secrets.token_hex(32), "hour": 4,
                                             # spread over the half hour: the export of 03:00 is long done
                                             "minute": 0 if name == "server" else int(hashlib.sha256(name.encode()).hexdigest(), 16) % 60,
                                             "enabled": True, **KEEP}
                self.save()
            return self.data["scopes"][name]

    def ssh_key(self, name):
        """(private in OpenSSH form, public line) of one backup, made on first use."""
        from cryptography.hazmat.primitives import serialization as s
        from cryptography.hazmat.primitives.asymmetric.ed25519 import Ed25519PrivateKey
        with self.lock:
            scope = self.scope(name)
            if "ssh" not in scope:
                key = Ed25519PrivateKey.generate()
                scope["ssh"] = [key.private_bytes(s.Encoding.PEM, s.PrivateFormat.OpenSSH, s.NoEncryption()).decode(),
                                key.public_key().public_bytes(s.Encoding.OpenSSH, s.PublicFormat.OpenSSH).decode() + " konbi-backups"]
                self.save()
            return scope["ssh"]


def host_key(address, port):
    """The server's key, for the person to check, then pinned."""
    import paramiko
    try:
        with socket.create_connection((address, port), timeout=10) as sock:
            transport = paramiko.Transport(sock)
            try:
                transport.start_client(timeout=10)
                key = transport.get_remote_server_key()
            finally:
                transport.close()
    except (OSError, paramiko.SSHException) as e:
        raise Refused(409, "no answer from that server") from e
    return {"line": f"{key.get_name()} {key.get_base64()}",
            "fingerprint": "SHA256:" + base64.b64encode(hashlib.sha256(key.asbytes()).digest()).decode().rstrip("=")}


def due_after(scope, moment):
    """The first time after `moment` (UTC) at which the backup is due."""
    at = moment.replace(hour=scope["hour"], minute=scope["minute"], second=0, microsecond=0)
    return at if at > moment else at + timedelta(days=1)


class Backups:
    def __init__(self, zb, state, directory, status_file, mailserver, people, photos, allowed=(), notify=None):
        """directory: admin(person), member(person), mail(person), by_mail(address);
        photos(address) → the folders of their Photos under the volume. notify(to, subject, text, lang)
        sends the mail that follows each backup (then directory.admin_mails() too)."""
        self.zb, self.state, self.directory, self.status_file = zb, state, directory, status_file
        self.mailserver, self.people, self.photos, self.allowed = mailserver, people, photos, {h.lower() for h in allowed}
        self.notify = notify
        self.changing = threading.Lock()
        self.queue = queue.Queue()
        self.busy = {}                      # scope → "queued" | "reading" | "sending"
        self.probes = {}

    # who
    def scope_of(self, person, wanted):
        if wanted == "server":
            if not self.directory.admin(person): raise Refused(403, "administrators only")
            return "server"
        if wanted not in (None, "", "mine"): raise Refused(400, "bad scope")
        return "p-" + person

    def check(self, person):
        if not (self.directory.member(person) or self.directory.admin(person)): raise Refused(403, "no access")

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

    def _schedule(self, scope):
        if not scope.get("repo"): return None
        try: return self.zb.call("GET", f"/backups/{scope['schedule']}")
        except Failed: return None

    def overview(self, person, wanted=None):
        name = self.scope_of(person, wanted)
        scope = self.state.scope(name)
        out = {"scope": "server" if name == "server" else "mine", "admin": self.directory.admin(person),
               "recoverySaved": bool(scope.get("saved")), "destination": None, "snapshots": [],
               "running": self.busy.get(name), "missed": scope.get("missed") or [],
               "schedule": {k: scope[k] for k in ("hour", "minute", "enabled", "daily", "weekly", "monthly")}}
        if name == "server": out["prepared"] = self.prepared()
        if not scope.get("repo"): return out
        out["destination"] = {"kind": scope["kind"], "where": scope["where"], "healthy": True}
        schedule = self._schedule(scope)
        if not schedule:
            out["destination"]["healthy"] = False
            return out
        out.update(status=schedule.get("lastBackupStatus"), lastAt=schedule.get("lastBackupAt"),
                   error=(schedule.get("lastBackupError") or scope.get("error") or "")[:300] or None,
                   nextAt=int(due_after(scope, datetime.now(timezone.utc)).timestamp() * 1000) if scope["enabled"] else None)
        try:
            found = self.zb.call("GET", f"/repositories/{scope['repo']}/snapshots?backupId={scope['schedule']}")
            out["snapshots"] = [{"id": s["short_id"], "time": s["time"], "size": s["size"]} for s in sorted(found, key=lambda s: -s["time"])[:60]]
        except Failed:
            out["destination"]["healthy"] = False
        return out

    # where
    def probe(self, person, data):
        recent = [t for t in self.probes.get(person, []) if time.time() - t < 60]
        if len(recent) >= 10: raise Refused(429, "too many")
        self.probes[person] = [*recent, time.time()]
        address = resolve(host_name(data.get("host", "")), self.directory.admin(person), self.allowed)
        return host_key(address, number(data.get("port"), 1, 65535, "port"))

    def destination(self, person, wanted, data):
        name = self.scope_of(person, wanted)
        scope, any_address, kind = self.state.scope(name), self.directory.admin(person), data.get("kind")
        if kind == "sftp":
            kind_of_key = text(data, "hostKey", r"(ssh-ed25519|ssh-rsa|ecdsa-sha2-nistp\d+) [A-Za-z0-9+/=]{20,1500}")
            host, port = host_name(data.get("host", "")), number(data.get("port"), 1, 65535, "port")
            user, path = text(data, "user", r"[A-Za-z0-9._@-]{1,64}"), text(data, "path")
            address = resolve(host, any_address, self.allowed)            # pinned: the name is not asked again
            config = {"backend": "sftp", "host": address, "port": port, "user": user, "path": path,
                      "privateKey": self.state.ssh_key(name)[0], "skipHostKeyCheck": False,
                      "knownHosts": f"{address if port == 22 else f'[{address}]:{port}'} {kind_of_key}"}
            where = f"{user}@{host}:{path}"
        elif kind == "s3":
            endpoint = text(data, "endpoint", r"https?://[^\s\x00-\x1f/?#@]{3,300}/?")
            if not any_address and not endpoint.startswith("https://"): raise Refused(400, "bad endpoint")
            resolve(urllib.parse.urlsplit(endpoint).hostname or "", any_address, self.allowed)
            bucket = text(data, "bucket", r"[A-Za-z0-9._/-]{1,200}")
            config = {"backend": "s3", "endpoint": endpoint, "bucket": bucket, "accessKeyId": text(data, "accessKeyId"),
                      "secretAccessKey": text(data, "secretAccessKey")}
            where = f"{endpoint.rstrip('/')}/{bucket}"
        else:
            raise Refused(400, "bad kind")
        with self.changing:
            if name in self.busy: raise Refused(409, "running")
            unique = f"{name}-{secrets.token_hex(3)}"
            try:                                     # the new one first: a refused one changes nothing
                repo = self.zb.call("POST", "/repositories", {"name": unique, "config": {**config, "customPassword": scope["password"]}})["repository"]
                made = self.zb.call("POST", "/backups", {"name": unique, "volumeId": self.zb.volume()["shortId"], "repositoryId": repo["shortId"],
                                                         "enabled": False, "cronExpression": "0 4 * * *",
                                                         "includePaths": SERVER_PATHS if name == "server" else [f"/people/{person}"],
                                                         "retentionPolicy": self.retention(scope)})
            except Failed as e:
                raise Refused(409, f"destination refused: {e.said}") from e
            self.forget(scope)                       # the old one; its data stays where it is
            with self.state.lock:
                scope.update(repo=repo["shortId"], schedule=made["shortId"], kind=kind, where=where, since=time.time())
                self.state.save()

    def forget(self, scope):
        if not scope.get("repo"): return
        for path in (f"/backups/{scope['schedule']}", f"/repositories/{scope['repo']}"):
            try: self.zb.call("DELETE", path)
            except Failed: pass

    # when
    def retention(self, scope):
        return {"keepDaily": scope["daily"], "keepWeekly": scope["weekly"], "keepMonthly": scope["monthly"]}

    def change_schedule(self, person, wanted, data):
        name = self.scope_of(person, wanted)
        when = {"hour": number(data.get("hour"), 0, 23, "hour"), "minute": number(data.get("minute"), 0, 59, "minute"),
                "enabled": bool(data.get("enabled")), "daily": number(data.get("daily"), 1, 90, "daily"),
                "weekly": number(data.get("weekly"), 0, 52, "weekly"), "monthly": number(data.get("monthly"), 0, 60, "monthly")}
        scope = self.state.scope(name)
        with self.state.lock:
            scope.update(when, since=time.time())
            self.state.save()

    def run(self, person, wanted):
        name = self.scope_of(person, wanted)
        scope = self.state.scope(name)
        if not scope.get("repo"): raise Refused(409, "no destination")
        if name == "server" and not (self.prepared() or {}).get("ok"): raise Refused(409, "nothing prepared")
        self.enqueue(name)

    def enqueue(self, name):
        with self.changing:
            if name in self.busy: return
            self.busy[name] = "queued"
        self.queue.put(name)

    def tick(self, now=None):
        """Queue what is due: its time has passed since the last try (or since it was set up)."""
        now = now or datetime.now(timezone.utc)
        with self.state.lock:
            scopes = list(self.state.data["scopes"].items())
        for name, scope in scopes:
            if not (scope.get("repo") and scope["enabled"]): continue
            last = datetime.fromtimestamp(max(scope.get("tried", 0), scope.get("since", 0)), timezone.utc)
            if due_after(scope, last) <= now: self.enqueue(name)

    def work(self, name, wait=time.sleep):
        """One backup: read what must be read, say what to include, have Zerobyte send it, wait,
        then say by mail how it went."""
        scope = self.state.scope(name)
        outcome = None
        try:
            self.zb.ensure()                                          # its account and volume, after a start
            with self.state.lock:
                scope.update(tried=time.time(), error=None, missed=[])
                self.state.save()
            paths, missed = SERVER_PATHS, []
            if name != "server":
                person = name[2:]
                folder = os.path.join(self.people, person)
                if not (self.directory.member(person) or self.directory.admin(person)):
                    shutil.rmtree(folder, ignore_errors=True)       # no mail account any more: no more copies
                    return
                self.busy[name] = "reading"
                address = self.directory.mail(person)
                missed = export.person(self.mailserver, address, folder)
                parts = {kind: f"/people/{person}/{kind}" for kind in ("mail", "contacts", "calendars")}
                parts["drive"] = f"/files/sftpgo-data/data/{person}"
                try:
                    parts.update(self.photos(address))
                except Exception as e:
                    print(f"backups: photos not found: {type(e).__name__}", flush=True)
                    missed.append("photos")
                parts = {k: v for k, v in parts.items() if self.zb.has(v)}
                paths = list(parts.values())
                with self.state.lock:
                    scope["parts"] = {**scope.get("parts", {}), **parts}      # what was once saved stays browsable
                    scope["missed"] = missed
                    self.state.save()
            if not scope.get("repo"): return
            self.busy[name] = "sending"
            self.zb.call("PATCH", f"/backups/{scope['schedule']}", {"repositoryId": scope["repo"], "cronExpression": "0 4 * * *", "enabled": False,
                                                                    "includePaths": paths, "retentionPolicy": self.retention(scope)})
            self.zb.call("POST", f"/backups/{scope['schedule']}/run")
            for _ in range(12 * 720):                                    # twelve hours at most
                wait(5)
                if (self._schedule(scope) or {}).get("lastBackupStatus") != "in_progress": break
            outcome = self.result(name, scope)
        except Exception as e:
            print(f"backups: a backup failed to start: {type(e).__name__} {str(e)[:120]}", flush=True)
            with self.state.lock:
                scope["error"] = getattr(e, "said", None) or "the backup couldn't be started"
                self.state.save()
            outcome = ("failed", scope["error"])
        finally:
            self.busy.pop(name, None)
        if outcome: self.tell(name, scope, *outcome)

    def result(self, name, scope):
        """(kind, what Zerobyte said) of the run that just ended."""
        schedule = self._schedule(scope) or {}
        kind = {"success": "ok", "warning": "partial", "in_progress": "running"}.get(schedule.get("lastBackupStatus"), "failed")
        if name == "server" and kind in ("ok", "partial") and not self.fresh(): kind = "stale"
        return kind, schedule.get("lastBackupError")

    def fresh(self):
        """Whether the nightly export worked, less than 36 hours ago."""
        said = self.prepared()
        if not (said and said["ok"]): return False
        try: at = datetime.fromisoformat(said["at"].replace("Z", "+00:00"))
        except ValueError: return False
        return datetime.now(timezone.utc) - at < timedelta(hours=36)

    def tell(self, name, scope, kind, error):
        """To the person whose backup it is; the server's goes to the administrators."""
        if not self.notify: return
        try:
            to = self.directory.admin_mails() if name == "server" else [self.directory.mail(name[2:])]
            subject, text = mails.message(scope.get("lang"), kind, name == "server", scope.get("where", "?"),
                                          scope.get("missed") or (), error, os.environ.get("BRAND_NAME", "konbi"))
        except Exception as e:
            print(f"backups: no mail about a backup: {type(e).__name__}", flush=True)
            return
        for address in to:
            try: self.notify(address, subject, text, scope.get("lang"))
            except Exception as e: print(f"backups: a mail about a backup was not sent: {type(e).__name__}", flush=True)

    def remember_language(self, person, wanted, lang):
        """The webmail's language, as the app last said it: that of the mails."""
        if not (lang and re.fullmatch(r"[a-zA-Z]{2}([-_][A-Za-z]{2,4})?", lang)): return
        scope = self.state.scope(self.scope_of(person, wanted))
        with self.state.lock:
            if scope.get("lang") != lang:
                scope["lang"] = lang
                self.state.save()

    # what
    def _snapshot(self, scope, snapshot):
        if not scope.get("repo") or not re.fullmatch(r"[0-9a-f]{8,64}", snapshot): raise Refused(404, "no such backup")
        return f"/repositories/{scope['repo']}/snapshots/{snapshot}"

    def roots(self, name, scope):
        """The first folders the app shows, and where each is in the backup."""
        if name == "server": return {k.strip("/"): SOURCE + k for k in SERVER_PATHS}
        return {k: SOURCE + v for k, v in scope.get("parts", {}).items()}

    def real(self, name, scope, path):
        first, _, rest = inside(path)[1:].partition("/")
        root = self.roots(name, scope).get(first)
        if not root: raise Refused(404, "no such folder")
        return root + ("/" + rest if rest else "")

    def files(self, person, wanted, snapshot, path):
        name = self.scope_of(person, wanted)
        scope, path = self.state.scope(name), inside(path)
        base = self._snapshot(scope, snapshot)
        if path == "/":
            return {"path": "/", "more": False, "files": [{"name": k, "path": "/" + k, "dir": True, "size": None} for k in sorted(self.roots(name, scope))]}
        real = self.real(name, scope, path)
        found = self.zb.call("GET", base + "/files?limit=500&path=" + urllib.parse.quote(real, safe=""))
        return {"path": path, "more": bool(found.get("hasMore")),
                "files": sorted(({"name": f["name"], "path": path + "/" + f["name"], "dir": f["type"] == "dir", "size": f.get("size")}
                                 for f in found["files"] if f["path"] != real), key=lambda f: (not f["dir"], f["name"].lower()))}

    def file(self, person, wanted, snapshot, path):
        name = self.scope_of(person, wanted)
        scope = self.state.scope(name)
        real = self.real(name, scope, path)
        data = self.zb.call("GET", self._snapshot(scope, snapshot) + "/dump?kind=file&path=" + urllib.parse.quote(real, safe=""), limit=MAX_FILE)
        if len(data) > MAX_FILE: raise Refused(413, "too large")
        return data

    def recovery_key(self, person, wanted):
        scope = self.state.scope(self.scope_of(person, wanted))
        with self.state.lock:
            scope["saved"] = True
            self.state.save()
        return scope["password"]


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


def chat_signal(handler):
    """chat-service only, with its own secret: a signal to one person's devices."""
    secret = os.environ.get("CHAT_SIGNAL_SECRET", "")
    given = handler.headers.get("X-Signal-Secret", "")
    if len(secret) < 32 or not hmac.compare_digest(given.encode(), secret.encode()): raise Refused(403, "forbidden")
    domain = os.environ["MAIL_DOMAIN"]
    try: mail = str(json.loads(handler.body())["mail"])
    except (ValueError, KeyError, TypeError) as e: raise Refused(400, "bad request") from e
    if not re.fullmatch(r"[A-Za-z0-9][A-Za-z0-9._+-]{0,63}@" + re.escape(domain), mail): raise Refused(400, "bad address")
    found, sent = chatsignal.signal(os.environ.get("STALWART_URL", "http://stalwart:8080"), mail,
                                    f"backup-reader@{domain}", os.environ["BACKUP_MAIL_PASSWORD"])
    handler.send(200, {"devices": found, "sent": sent})


def api_handler(backups):
    class Api(Base):
        def handle_any(self):
            def work():
                self.person = None
                path, _, query = self.path.partition("?")
                if self.command == "GET" and path == "/healthz": return self.send(200, {"ok": True})
                if self.command == "POST" and path == "/chat-signal": return chat_signal(self)
                key = self.headers.get("Authorization", "")
                self.person = backups.state.person_of(key[7:]) if key.startswith("Bearer ") else None
                if not self.person: raise Refused(401, "unknown key")
                backups.check(self.person)
                raw = self.body()
                try: data = json.loads(raw) if raw else {}
                except ValueError as e: raise Refused(400, "bad json") from e
                if not isinstance(data, dict): raise Refused(400, "bad json")
                args = dict(urllib.parse.parse_qsl(query))
                who, scope = self.person, args.get("scope")
                snap = re.fullmatch(r"/snapshots/([0-9a-f]+)/(files|file)", path)
                route = (self.command, path)
                if route == ("GET", "/me"):
                    backups.remember_language(who, scope, args.get("lang"))
                    return self.send(200, backups.overview(who, scope))
                if route == ("GET", "/ssh-key"): return self.send(200, {"key": backups.state.ssh_key(backups.scope_of(who, scope))[1]})
                if route == ("POST", "/host-key"): return self.send(200, backups.probe(who, data))
                if route == ("PUT", "/destination"): backups.destination(who, scope, data); return self.send(200, {"ok": True})
                if route == ("PUT", "/schedule"): backups.change_schedule(who, scope, data); return self.send(200, {"ok": True})
                if route == ("POST", "/run"): backups.run(who, scope); return self.send(200, {"ok": True})
                if route == ("POST", "/recovery-key"): return self.send(200, {"key": backups.recovery_key(who, scope)})
                if self.command == "GET" and snap:
                    if snap[2] == "files": return self.send(200, backups.files(who, scope, snap[1], args.get("path")))
                    return self.send(200, backups.file(who, scope, snap[1], args.get("path")), "application/octet-stream")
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
                if not re.fullmatch(r"[a-z0-9][a-z0-9._-]{1,63}", person): raise Refused(403, "no access")
                backups.check(person)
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
        self.admins = self._group(os.environ.get("BACKUP_ADMIN_GROUP", "lldap_admin"))
        self.members = self._group(os.environ.get("BACKUP_MEMBER_GROUP", "mail"))
        self.server = Server(os.environ.get("LDAP_URL", "ldap://lldap:3890"))

    def _group(self, name): return f"cn={name},ou=groups,{self.base}".lower()

    def _search(self, query):
        from ldap3 import Connection, SUBTREE
        with Connection(self.server, *self.bind, auto_bind=True, receive_timeout=15) as c:
            c.search(f"ou=people,{self.base}", query, SUBTREE, attributes=["uid", "mail", "memberOf"])
            return [(str(e.uid), str(e.mail), [str(g).lower() for g in (e.memberOf.values if "memberOf" in e else [])]) for e in c.entries]

    def _person(self, person):
        from ldap3.utils.conv import escape_filter_chars
        return self._search(f"(uid={escape_filter_chars(person)})")

    def admin(self, person): return any(self.admins in groups for _, _, groups in self._person(person))
    def member(self, person): return any(self.members in groups for _, _, groups in self._person(person))

    def admin_mails(self):
        return [mail.lower() for _, mail, groups in self._search("(mail=*)") if self.admins in groups]

    def mail(self, person):
        found = self._person(person)
        if len(found) != 1: raise RuntimeError("person not found")
        return found[0][1].lower()

    def by_mail(self, address):
        from ldap3.utils.conv import escape_filter_chars
        found = self._search(f"(mail={escape_filter_chars(address)})")
        return found[0][0] if len(found) == 1 else ""


def immich_folders(url, key):
    """address → the folders of their Photos under the volume (none without an account)."""
    def folders(address):
        if not key: raise RuntimeError("no Immich key")
        req = urllib.request.Request(url.rstrip("/") + "/api/admin/users", headers={"x-api-key": key})
        with urllib.request.urlopen(req, timeout=20) as r: users = json.load(r)
        user = next((u for u in users if str(u.get("email", "")).lower() == address), None)
        if not user or not re.fullmatch(r"[0-9a-f-]{36}", str(user.get("id"))): return {}
        label = user.get("storageLabel") or user["id"]
        out = {"photos": f"/files/immich-data/upload/{user['id']}"}
        if re.fullmatch(r"[A-Za-z0-9][A-Za-z0-9._-]*", label): out["library"] = f"/files/immich-data/library/{label}"
        return out
    return folders


def prepare(zb):
    """Zerobyte's account and volume, once it answers; checked again before each backup (work),
    not every hour: that would start it for nothing."""
    while True:
        try:
            zb.ensure()
            return
        except Exception as e:
            print(f"backups: zerobyte not ready: {type(e).__name__} {str(e)[:200]}", flush=True)
            time.sleep(5)


def main():
    secret = os.environ.get("BACKUP_PROVISION_SECRET", "").encode()
    password = os.environ.get("BACKUP_ZEROBYTE_PASSWORD", "")
    if len(secret) < 32 or len(password) < 32: raise SystemExit("BACKUP_PROVISION_SECRET and BACKUP_ZEROBYTE_PASSWORD (32 characters or more) are required")
    zb = Zerobyte(os.environ.get("ZEROBYTE_URL", "http://zerobyte:4096"), password)
    domain = os.environ["MAIL_DOMAIN"]
    backups = Backups(zb, State(os.path.join(os.environ.get("STATE_DIR", "/state"), "backups.json")), Directory(),
                      os.environ.get("EXPORT_STATUS", "/export-status/STATUS"),
                      export.Mailserver(os.environ.get("STALWART_URL", "http://stalwart:8080"), f"backup-reader@{domain}", os.environ["BACKUP_MAIL_PASSWORD"]),
                      os.environ.get("PEOPLE_DIR", "/people"),
                      immich_folders(os.environ.get("IMMICH_URL", "http://immich-server:2283"), os.environ.get("IMMICH_BACKUP_API_KEY", "")),
                      os.environ.get("BACKUP_PRIVATE_HOSTS", "").replace(",", " ").split(), mails.mailer())

    def runner():
        while True: backups.work(backups.queue.get())

    def clock():
        while True:
            time.sleep(60)
            try: backups.tick()
            except Exception as e: print(f"backups: schedule check failed: {type(e).__name__}", flush=True)

    for work in (lambda: prepare(zb), runner, clock):
        threading.Thread(target=work, daemon=True).start()
    provision = ThreadingHTTPServer(("0.0.0.0", 8001), provision_handler(backups, secret, os.environ.get("BACKUP_ORIGIN", "http://backup-service:8000")))
    threading.Thread(target=provision.serve_forever, daemon=True).start()
    print("backup-service: API on 8000, provisioning on 8001", flush=True)
    ThreadingHTTPServer(("0.0.0.0", 8000), api_handler(backups)).serve_forever()


if __name__ == "__main__":
    main()
