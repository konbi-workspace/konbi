"""import-service: copies a person's Gmail into their mailbox here (README, "Mail import").

Port 8000, internal network only: the requests of the webmail's "Import mail" page. Each person
with a mail account has at most one import, and sees only that.
Port 8001: POST /provision, which Bulwark calls (signed with IMPORT_PROVISION_SECRET).

One import runs at a time, as an imapsync child process: from imap.gmail.com (the only source;
no client names a host) into Stalwart, signing in as "<person's address>%import-writer@<domain>"
(Stalwart permission `impersonate`). Nothing is deleted on either side and nothing is written
outside Import/. imapsync's output names messages, so it is read for progress and never logged.
The app password is kept encrypted (IMPORT_SECRET_KEY) until the import ends, 30 days at most.
"""
import hashlib, hmac, imaplib, json, os, re, secrets, shutil, ssl, subprocess, tempfile, threading, time, urllib.parse
from datetime import datetime, timezone
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer

import notify as mails

MAX_BODY = 8 * 1024
MAX_AGE = 120                        # of a provisioning request, seconds
KEEP_FREE = 10 * 1024**3             # bytes that must stay free on the disk
DAY = 24 * 3600
DAILY = 2_300_000_000                # Gmail cuts IMAP downloads at about 2.5 GB a day
KEEP_PASSWORD = 30 * DAY
RETRIES = (300, 900, 3600, 3 * 3600)  # after a run that copied nothing, then it needs the person
ACTIVE = ("queued", "running", "paused", "attention")
# What tells two messages apart, on both sides. imapsync's own two (Message-Id, Received) are absent from some
# messages (drafts, old sent mail), which it then skips; --addheader alone would number them by folder and copy
# those of the inbox twice, so date, sender and subject count too. --addheader is left for those with none.
IDENTIFY = ("Message-Id", "Received", "Date", "From", "Subject")
# Gmail's special-use folders, in copying order: a message goes to the first one that has it.
FOLDERS = [(None, "Inbox"), ("\\Sent", "Sent"), ("\\Drafts", "Drafts"), ("\\All", "All Mail")]


class Refused(Exception):
    def __init__(self, code, error):
        super().__init__(error)
        self.code, self.error = code, error


class BadPassword(Exception):
    pass


def quoted(name):
    return '"' + name.replace("\\", "\\\\").replace('"', '\\"') + '"'


class Imap:
    """A side of the copy: signs in once, never retries a refusal."""
    def __init__(self, host, port, verify):
        self.host, self.port, self.verify = host, port, verify

    def connect(self, user, password):
        context = ssl.create_default_context() if self.verify else ssl._create_unverified_context()
        c = imaplib.IMAP4_SSL(self.host, self.port, ssl_context=context, timeout=60)
        try:
            c.login(user, password)
        except imaplib.IMAP4.abort as e:          # Stalwart closes the connection on a refusal
            raise BadPassword from e
        except imaplib.IMAP4.error as e:
            raise BadPassword from e
        except UnicodeEncodeError as e:
            raise BadPassword from e
        return c


def folders_of(c):
    """[(name at the source, name here)] in copying order, found by special use: Gmail's names
    are in the account's language."""
    status, rows = c.list()
    if status != "OK": raise RuntimeError("list refused")
    by_use = {}
    for row in rows:
        m = re.fullmatch(r'\((.*?)\) (?:"(?:[^"\\]|\\.)*"|NIL) (?:"((?:[^"\\]|\\.)*)"|(\S+))', (row or b"").decode())
        if not m: continue
        name = re.sub(r"\\(.)", r"\1", m[2]) if m[2] is not None else m[3]
        for flag in m[1].split(): by_use[flag.lower()] = name
    out = [("INBOX", "Inbox")]
    for flag, here in FOLDERS[1:]:
        if flag.lower() in by_use: out.append((by_use[flag.lower()], here))
    return out


def measure(c, folders):
    out = []
    for there, here in folders:
        status, data = c.select(quoted(there), readonly=True)
        if status != "OK": raise RuntimeError("select refused")
        count, size = int(data[0]), 0
        if count:
            status, rows = c.fetch("1:*", "(RFC822.SIZE)")
            if status != "OK": raise RuntimeError("fetch refused")
            for row in rows:
                m = re.search(rb"RFC822.SIZE (\d+)", row[0] if isinstance(row, tuple) else row or b"")
                if m: size += int(m[1])
        out.append({"name": here, "messages": count, "bytes": size})
    return out


def totals(measured):
    """What will be copied: Gmail's All Mail already holds what Inbox and Sent show."""
    whole = next((f for f in measured if f["name"] == "All Mail"), None)
    if whole: return whole["messages"], whole["bytes"]
    return sum(f["messages"] for f in measured), sum(f["bytes"] for f in measured)


class State:
    """keys: person → hash of their konbi key; jobs: person → their import."""
    def __init__(self, path, secret):
        from cryptography.fernet import Fernet
        import base64
        self.box = Fernet(base64.urlsafe_b64encode(hashlib.sha256(secret).digest()))
        self.path, self.lock = path, threading.RLock()
        try:
            with open(path) as f: self.data = json.load(f)
        except FileNotFoundError:
            self.data = {}
        self.data.setdefault("keys", {})
        self.data.setdefault("jobs", {})

    def save(self):
        with self.lock:
            tmp = self.path + ".new"
            with open(os.open(tmp, os.O_WRONLY | os.O_CREAT | os.O_TRUNC, 0o600), "w") as f: json.dump(self.data, f)
            os.replace(tmp, self.path)

    def issue(self, person):
        key = "ki_" + secrets.token_urlsafe(32)
        with self.lock:
            self.data["keys"][person] = hashlib.sha256(key.encode()).hexdigest()
            self.save()
        return key

    def person_of(self, key):
        want = hashlib.sha256(key.encode()).hexdigest()
        with self.lock:
            return next((p for p, h in self.data["keys"].items() if hmac.compare_digest(h, want)), None)

    def seal(self, password): return self.box.encrypt(password.encode()).decode()

    def open(self, sealed): return self.box.decrypt(sealed.encode()).decode()


class Imports:
    def __init__(self, state, directory, source, target, writer, writer_password, scratch, free,
                 imapsync=("imapsync",), clock=time.time, brand="konbi"):
        self.state, self.directory, self.source, self.target = state, directory, source, target
        self.writer, self.writer_password, self.scratch, self.free = writer, writer_password, scratch, free
        self.imapsync, self.clock, self.brand = list(imapsync), clock, brand
        self.checks, self.process, self.running = {}, None, None
        with state.lock:                      # a restart interrupted it: it goes on
            for job in state.data["jobs"].values():
                if job["state"] == "running": job["state"] = "queued"

    def check_member(self, person):
        if not self.directory.member(person): raise Refused(403, "no access")

    @staticmethod
    def credentials(data):
        address, password = data.get("address"), data.get("password")
        if not isinstance(address, str) or not re.fullmatch(r"[A-Za-z0-9][A-Za-z0-9._%+-]{0,63}@[A-Za-z0-9.-]{1,190}\.[A-Za-z]{2,24}", address.strip()):
            raise Refused(400, "bad address")
        return address.strip().lower(), Imports.password(password)

    @staticmethod
    def password(value):
        clean = value.replace(" ", "") if isinstance(value, str) else ""      # Google shows it in groups of four
        if not re.fullmatch(r"[\x21-\x7e]{6,256}", clean): raise Refused(400, "bad password")
        return clean

    def look(self, person, address, password):
        recent = [t for t in self.checks.get(person, []) if self.clock() - t < 600]
        if len(recent) >= 10: raise Refused(429, "too many")
        self.checks[person] = [*recent, self.clock()]
        try:
            c = self.source.connect(address, password)
        except BadPassword as e:
            raise Refused(409, "sign-in refused") from e
        except OSError as e:
            raise Refused(502, "no answer from Gmail") from e
        try:
            folders = folders_of(c)
            measured = measure(c, folders)
        finally:
            try: c.logout()
            except (OSError, imaplib.IMAP4.error): pass
        messages, size = totals(measured)
        free = self.free()
        return {"folders": measured, "messages": messages, "bytes": size,
                "fits": free - 2 * size >= KEEP_FREE, "free": free,
                "allMail": any(f["name"] == "All Mail" for f in measured)}

    # what the page asks
    def overview(self, person):
        with self.state.lock:
            job = self.state.data["jobs"].get(person)
            if not job: return {"import": None}
            keys = ("state", "address", "messages", "bytes", "doneMessages", "doneBytes", "folder", "reason", "until")
            return {"import": {k: job.get(k) for k in keys}}

    def create(self, person, data):
        address, password = self.credentials(data)
        with self.state.lock:
            if (self.state.data["jobs"].get(person) or {}).get("state") in ACTIVE: raise Refused(409, "already importing")
        found = self.look(person, address, password)
        if not found["fits"]: raise Refused(409, "not enough space")
        with self.state.lock:
            if (self.state.data["jobs"].get(person) or {}).get("state") in ACTIVE: raise Refused(409, "already importing")
            self.state.data["jobs"][person] = {
                "state": "queued", "address": address, "password": self.state.seal(password), "id": secrets.token_hex(8),
                "created": self.clock(), "messages": found["messages"], "bytes": found["bytes"], "doneMessages": 0,
                "doneBytes": 0, "window": [], "tries": 0, "folder": None, "reason": None, "until": None}
            self.state.save()

    def new_password(self, person, data):
        password = self.password(data.get("password"))
        with self.state.lock:
            job = self.state.data["jobs"].get(person)
            if not job or job["state"] != "attention": raise Refused(409, "nothing waiting for a password")
            address = job["address"]
        try:
            self.source.connect(address, password).logout()
        except BadPassword as e:
            raise Refused(409, "sign-in refused") from e
        except OSError as e:
            raise Refused(502, "no answer from Gmail") from e
        with self.state.lock:
            job.update(state="queued", password=self.state.seal(password), created=self.clock(), tries=0, reason=None, until=None)
            self.state.save()

    def cancel(self, person):
        with self.state.lock:
            job = self.state.data["jobs"].get(person)
            if not job: return
            job.pop("password", None)
            job.update(state="cancelled", reason=None, until=None)
            self.state.save()
            if self.running == person and self.process: self.process.terminate()

    def remember_language(self, person, lang):
        if not (lang and re.fullmatch(r"[a-zA-Z]{2}([-_][A-Za-z]{2,4})?", lang)): return
        with self.state.lock:
            job = self.state.data["jobs"].get(person)
            if job and job.get("lang") != lang:
                job["lang"] = lang
                self.state.save()

    # the work
    def next_due(self):
        now = self.clock()
        with self.state.lock:
            for person, job in self.state.data["jobs"].items():
                if job["state"] in ACTIVE and "password" in job and now - job["created"] > KEEP_PASSWORD:
                    job.pop("password")
                    job.update(state="attention", reason="expired", until=None)
                    self.state.save()
            due = [(j["created"], p) for p, j in self.state.data["jobs"].items()
                   if j["state"] == "queued" or (j["state"] == "paused" and (j["until"] or 0) <= now)]
        return min(due)[1] if due else None

    def settle(self, person, job_id, **change):
        """Write how a run ended, unless the import was cancelled or replaced meanwhile."""
        with self.state.lock:
            job = self.state.data["jobs"].get(person)
            if not job or job["id"] != job_id or job["state"] == "cancelled": return False
            job.update(change)
            if job["state"] == "done": job.pop("password", None)
            self.state.save()
            return True

    def work(self, person):
        with self.state.lock:
            job = self.state.data["jobs"][person]
            if job["state"] not in ("queued", "paused"): return
            now = self.clock()
            job["window"] = [w for w in job["window"] if now - w[0] < DAY]
            job.update(state="running", reason=None, until=None)
            self.state.save()
            job_id, address, sealed = job["id"], job["address"], job["password"]
            used = sum(w[1] for w in job["window"])
        def pause(reason, seconds): self.settle(person, job_id, state="paused", reason=reason, until=self.clock() + seconds)
        if not self.directory.member(person): return self.cancel(person)
        if used >= DAILY: return pause("daily limit", min(w[0] for w in job["window"]) + DAY - now)
        if self.free() < KEEP_FREE: return pause("disk full", 3600)
        password = self.state.open(sealed)
        here = self.directory.mail(person)
        try:
            c = self.source.connect(address, password)
            try: folders = folders_of(c)
            finally: c.logout()
        except BadPassword:
            if self.settle(person, job_id, state="attention", reason="sign-in refused"): self.tell(person, "password")
            return
        except (OSError, imaplib.IMAP4.error, RuntimeError):
            return pause("no answer from Gmail", 900)
        user = f"{here}%{self.writer}"
        try:                                  # checked here, once: imapsync would try a refusal five times
            self.target.connect(user, self.writer_password).logout()
        except (BadPassword, OSError):
            print("import: the mail server refused or did not answer the writer account", flush=True)
            return pause("server", 3600)
        self.run(person, job_id, address, password, user, folders, used, pause)

    def command(self, address, user, folders, secrets_dir, work_dir):
        a = [*self.imapsync,
             "--host1", self.source.host, "--port1", str(self.source.port), "--ssl1",
             "--user1", address, "--passfile1", os.path.join(secrets_dir, "p1"),
             "--host2", self.target.host, "--port2", str(self.target.port), "--ssl2",
             "--user2", user, "--passfile2", os.path.join(secrets_dir, "p2"),
             "--sslargs1", f"SSL_verify_mode={1 if self.source.verify else 0}",
             "--sslargs2", f"SSL_verify_mode={1 if self.target.verify else 0}",
             "--skipcrossduplicates", "--noreleasecheck", "--nolog", "--noid", "--nofoldersizes", "--nofoldersizesatend",
             "--addheader", *(a for h in IDENTIFY for a in ("--useheader", h)),
             "--errorsmax", "500", "--tmpdir", work_dir, "--pidfile", os.path.join(work_dir, "pid")]
        for there, name in folders:
            a += ["--folder", there, "--f1f2", f"{there}=Import/{address}/{name}"]
            a += ["--folderlast" if name == "All Mail" else "--folderfirst", there]
        return a

    def run(self, person, job_id, address, password, user, folders, used, pause):
        work_dir = tempfile.mkdtemp(prefix="run-", dir=self.scratch)
        copied = size = 0
        left = folder = stopped = None
        finished = False
        saved_at = 0
        try:
            for name, value in (("p1", password), ("p2", self.writer_password)):
                with open(os.open(os.path.join(work_dir, name), os.O_WRONLY | os.O_CREAT, 0o600), "w") as f: f.write(value)
            with self.state.lock:
                job = self.state.data["jobs"][person]
                if job["id"] != job_id or job["state"] != "running": return
                before = job["doneMessages"], job["doneBytes"]
                self.running = person
                self.process = subprocess.Popen(self.command(address, user, folders, work_dir, work_dir), cwd=work_dir,
                                                stdout=subprocess.PIPE, stderr=subprocess.STDOUT, text=True, errors="replace",
                                                env={"PATH": os.environ.get("PATH", "/usr/bin"), "HOME": work_dir})
            names = dict(folders)
            for line in self.process.stdout:
                if " copied to " in line:
                    m = re.search(r"\{(\d+)\}\s+copied to ", line)
                    if m:
                        copied += 1; size += int(m[1])
                        m = re.search(r"(\d+)/\d+ msgs left", line)
                        if m: left = int(m[1])
                elif line.startswith("Folder "):
                    m = re.match(r"Folder\s+\d+/\d+ \[(.*?)\]", line)
                    if m: folder = names.get(m[1], folder)
                elif "OVERQUOTA" in line or "bandwidth limits" in line:
                    stopped = stopped or "daily limit"
                elif line.startswith("Exiting with return value"):
                    finished = bool(re.match(r"Exiting with return value (0|11)\b", line))
                if not stopped and used + size >= DAILY: stopped = "daily limit"
                if self.clock() - saved_at >= 5:
                    saved_at = self.clock()
                    self.settle(person, job_id, doneMessages=before[0] + copied, doneBytes=before[1] + size, folder=folder)
                    if not stopped and self.free() < KEEP_FREE: stopped = "disk full"
                if stopped: self.process.terminate(); break
            self.process.stdout.close()
            code = self.process.wait()
        finally:
            if self.process and self.process.poll() is None: self.process.kill(); self.process.wait()
            self.process = self.running = None
            shutil.rmtree(work_dir, ignore_errors=True)
        with self.state.lock:
            job = self.state.data["jobs"].get(person)
            if not job or job["id"] != job_id or job["state"] == "cancelled": return
            if size: job["window"].append([self.clock(), size])
            job.update(doneMessages=before[0] + copied, doneBytes=before[1] + size, folder=folder)
            tries = 0 if copied else job["tries"] + 1
            job["tries"] = tries
            self.state.save()
        print(f"import: a run ended, code {code}, {copied} messages, {stopped or ('finished' if finished else 'interrupted')}", flush=True)
        if stopped == "daily limit": return pause(stopped, DAY)
        if stopped: return pause(stopped, 3600)
        if finished and code == 0:
            if self.settle(person, job_id, state="done", folder=None): self.tell(person, "done")
        elif tries > len(RETRIES):
            if self.settle(person, job_id, state="attention", reason="keeps failing"): self.tell(person, "failing")
        else:
            pause("interrupted", RETRIES[max(tries - 1, 0)])

    def tell(self, person, kind):
        """A message in the person's own inbox, put there with the same account that imports."""
        with self.state.lock:
            job = dict(self.state.data["jobs"][person])
        try:
            here = self.directory.mail(person)
            raw = mails.message(job.get("lang"), kind, here, job["address"], job["doneMessages"], self.brand)
            c = self.target.connect(f"{here}%{self.writer}", self.writer_password)
            try:
                status, _ = c.append("INBOX", None, imaplib.Time2Internaldate(self.clock()), raw)
                if status != "OK": raise RuntimeError("append refused")
            finally:
                c.logout()
        except Exception as e:
            print(f"import: a message about an import was not left: {type(e).__name__}", flush=True)


class Base(BaseHTTPRequestHandler):
    server_version = "konbi-import"
    sys_version = ""
    timeout = 120

    def log_request(self, code="-", size="-"):
        path = self.path.split("?", 1)[0]
        if path != "/healthz": self.log_message("%s %s %s %s", getattr(self, "person", None) or "-", self.command, path[:80], getattr(code, "value", code))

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
            self.log_message("failed: %s", type(e).__name__)
            self.send(502, {"error": "unavailable"})


def api_handler(imports):
    class Api(Base):
        def handle_any(self):
            def work():
                self.person = None
                path, _, query = self.path.partition("?")
                if self.command == "GET" and path == "/healthz": return self.send(200, {"ok": True})
                key = self.headers.get("Authorization", "")
                self.person = imports.state.person_of(key[7:]) if key.startswith("Bearer ") else None
                if not self.person: raise Refused(401, "unknown key")
                imports.check_member(self.person)
                raw = self.body()
                try: data = json.loads(raw) if raw else {}
                except ValueError as e: raise Refused(400, "bad json") from e
                if not isinstance(data, dict): raise Refused(400, "bad json")
                who, route = self.person, (self.command, path)
                if route == ("GET", "/import"):
                    imports.remember_language(who, dict(urllib.parse.parse_qsl(query)).get("lang"))
                    return self.send(200, imports.overview(who))
                if route == ("POST", "/check"): return self.send(200, imports.look(who, *imports.credentials(data)))
                if route == ("POST", "/import"): imports.create(who, data); return self.send(200, imports.overview(who))
                if route == ("POST", "/import/password"): imports.new_password(who, data); return self.send(200, imports.overview(who))
                if route == ("DELETE", "/import"): imports.cancel(who); return self.send(200, imports.overview(who))
                raise Refused(404, "not found")
            self.answer(work)
        do_GET = do_POST = do_DELETE = handle_any
    return Api


def provision_handler(imports, secret, origin):
    class Provision(Base):
        def do_GET(self):
            self.send(200 if self.path == "/healthz" else 404, {"ok": self.path == "/healthz"})

        def do_POST(self):
            def work():
                self.person = None
                if self.path != "/provision": raise Refused(404, "not found")
                body = self.body()
                want = hmac.new(secret, body, hashlib.sha256).hexdigest()
                if not hmac.compare_digest(want.encode(), self.headers.get("X-Provision-Signature", "").encode()): raise Refused(401, "bad signature")
                try:
                    req = json.loads(body)
                    fresh = abs(time.time() - float(req["ts"])) <= MAX_AGE
                    kind = f"{req['pluginId']}/{req['credentialId']}"
                    username = str(req["username"]).strip().lower()
                except (ValueError, KeyError, TypeError) as e: raise Refused(400, "bad request") from e
                if not fresh: raise Refused(401, "stale")
                if kind != "import/service": raise Refused(404, "unknown credential")
                person = imports.directory.by_mail(username) if "@" in username else username
                if not re.fullmatch(r"[a-z0-9][a-z0-9._-]{1,63}", person): raise Refused(403, "no access")
                imports.check_member(person)
                self.person = person
                self.send(200, {"secret": imports.state.issue(person), "origin": origin, "username": person})
            self.answer(work)
    return Provision


class Directory:
    """LLDAP, read only."""
    def __init__(self):
        from ldap3 import Server
        self.base = os.environ["LDAP_BASE_DN"]
        self.bind = (os.environ["LDAP_BIND_DN"], os.environ["LDAP_BIND_PASSWORD"])
        self.members = f"cn={os.environ.get('IMPORT_MEMBER_GROUP', 'mail')},ou=groups,{self.base}".lower()
        self.server = Server(os.environ.get("LDAP_URL", "ldap://lldap:3890"))

    def _search(self, attribute, value):
        from ldap3 import Connection, SUBTREE
        from ldap3.utils.conv import escape_filter_chars
        with Connection(self.server, *self.bind, auto_bind=True, receive_timeout=15) as c:
            c.search(f"ou=people,{self.base}", f"({attribute}={escape_filter_chars(value)})", SUBTREE, attributes=["uid", "mail", "memberOf"])
            return [(str(e.uid), str(e.mail), [str(g).lower() for g in (e.memberOf.values if "memberOf" in e else [])]) for e in c.entries]

    def member(self, person): return any(self.members in groups for _, _, groups in self._search("uid", person))

    def mail(self, person):
        found = self._search("uid", person)
        if len(found) != 1: raise RuntimeError("person not found")
        return found[0][1].lower()

    def by_mail(self, address):
        found = self._search("mail", address)
        return found[0][0] if len(found) == 1 else ""


def main():
    secret = os.environ.get("IMPORT_PROVISION_SECRET", "").encode()
    key = os.environ.get("IMPORT_SECRET_KEY", "").encode()
    if len(secret) < 32 or len(key) < 32: raise SystemExit("IMPORT_PROVISION_SECRET and IMPORT_SECRET_KEY (32 characters or more) are required")
    folder = os.environ.get("STATE_DIR", "/state")
    scratch = os.path.join(folder, "scratch")
    shutil.rmtree(scratch, ignore_errors=True)       # what a killed run left, its password files included
    os.makedirs(scratch, mode=0o700)
    domain = os.environ["MAIL_DOMAIN"]
    imports = Imports(State(os.path.join(folder, "imports.json"), key), Directory(),
                      Imap("imap.gmail.com", 993, verify=True),
                      # Stalwart, on the stack's own network: its certificate is for its public name.
                      Imap(os.environ.get("STALWART_HOST", "stalwart"), 993, verify=False),
                      f"import-writer@{domain}", os.environ["IMPORT_MAIL_PASSWORD"], scratch,
                      lambda: shutil.disk_usage(folder).free, brand=os.environ.get("BRAND_NAME", "konbi"))

    def runner():
        while True:
            person = None
            try:
                person = imports.next_due()
                if person: imports.work(person)
            except Exception as e:
                print(f"import: a run failed: {type(e).__name__}", flush=True)
                if person:
                    with imports.state.lock:
                        job = imports.state.data["jobs"].get(person)
                        if job and job["state"] == "running":
                            job.update(state="paused", reason="interrupted", until=time.time() + 900)
                            imports.state.save()
            time.sleep(5)

    threading.Thread(target=runner, daemon=True).start()
    provision = ThreadingHTTPServer(("0.0.0.0", 8001), provision_handler(imports, secret, os.environ.get("IMPORT_ORIGIN", "http://import-service:8000")))
    threading.Thread(target=provision.serve_forever, daemon=True).start()
    print("import-service: API on 8000, provisioning on 8001", flush=True)
    ThreadingHTTPServer(("0.0.0.0", 8000), api_handler(imports)).serve_forever()


if __name__ == "__main__":
    main()
