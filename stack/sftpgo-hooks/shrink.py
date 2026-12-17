"""Drive's "Reduce size" for a PDF (drive_service.py; README, "Shrinking PDFs").

A job per request, done one after the other: the file is fetched from SFTPGo as the person
(a key made for the job and deleted after, so their rights and quota apply), rewritten by
the shrinker (shrink_engine.py, its own container) and saved as a copy beside the original,
which is never changed. A result that isn't smaller is thrown away."""
import json, os, posixpath, queue, secrets, shutil, socket, tempfile, threading, time, urllib.error, urllib.parse, urllib.request
from http.server import ThreadingHTTPServer

ENGINE = os.environ.get("SHRINK_URL", "http://pdf-shrink:8007").rstrip("/")
KEY_NAME = "konbi PDF shrink"
LIMIT = 200 * 1024 * 1024
SENT_LIMIT = 25 * 1024 * 1024                 # a file sent with the request (Mail's "Compress")
LEVELS = ("light", "medium", "strong")
WAITING = 5                                   # jobs not finished, for everyone
KEEP = 3600                                   # seconds a finished job can still be asked about

class Error(Exception):
    def __init__(self, status, code):
        super().__init__(code); self.status, self.code = status, code

_jobs, _lock, _queue, _worker = {}, threading.Lock(), queue.Queue(), []
_sending = set()                              # who has a sent file being rewritten

def shrinker_addresses():
    try: return {a[4][0] for a in socket.getaddrinfo(urllib.parse.urlsplit(ENGINE).hostname, None)}
    except OSError: return set()

class Server(ThreadingHTTPServer):
    """This service's own ports, closed to the shrinker: it shares a network with us so that
    we can reach it, and has nothing to ask (should a file ever take Ghostscript over)."""
    def verify_request(self, request, client_address):
        return client_address[0] not in shrinker_addresses()

def clean_path(path):
    p = str(path or "")
    if not p.startswith("/") or posixpath.normpath(p) != p or any(ord(c) < 32 for c in p) or not p.lower().endswith(".pdf"):
        raise Error(400, "not a pdf")
    return p

def clean_word(word):
    """The word the copy's name gets, in the person's language."""
    w = str(word or "small").strip()
    if not 0 < len(w) <= 20 or any(c in "/\\()" or ord(c) < 32 for c in w): raise Error(400, "bad word")
    return w

def copy_name(name, word, taken):
    stem = name[:-4][:180]
    for n in range(1, 100):
        candidate = f"{stem} ({word}{'' if n == 1 else f' {n}'}).pdf"
        if candidate not in taken: return candidate
    raise Error(409, "exists")

def submit(uid, mail, path, level, word=None):
    """Queue a job; returns its id."""
    job = {"uid": uid, "mail": mail, "path": clean_path(path), "level": level, "word": clean_word(word), "state": "queued", "at": time.time()}
    if level not in LEVELS: raise Error(400, "bad level")
    with _lock:
        for k in [k for k, j in _jobs.items() if j["state"] in ("done", "failed") and time.time() - j["at"] > KEEP]: del _jobs[k]
        open_ = [j for j in _jobs.values() if j["state"] in ("queued", "working")]
        if any(j["uid"] == uid for j in open_): raise Error(429, "one at a time")
        if len(open_) >= WAITING: raise Error(429, "busy")
        job_id = secrets.token_urlsafe(12); _jobs[job_id] = job
        if not _worker:
            _worker.append(threading.Thread(target=_work, daemon=True)); _worker[0].start()
    _queue.put(job_id)
    return job_id

def once(uid, level, body, size, engine=None):
    """A smaller PDF from one sent with the request (an attachment being written): nothing is
    kept and nothing is saved in Drive. One at a time for a person, a few for everyone."""
    if level not in LEVELS: raise Error(400, "bad level")
    if not 0 < size <= SENT_LIMIT: raise Error(413, "too large")
    with _lock:
        if uid in _sending: raise Error(429, "one at a time")
        if len(_sending) >= WAITING: raise Error(429, "busy")
        _sending.add(uid)
    try:
        with tempfile.TemporaryDirectory() as tmp:
            source, result = tmp + "/in.pdf", tmp + "/out.pdf"
            with open(source, "wb") as f:
                left = size
                while left:
                    piece = body.read(min(left, 1 << 20))
                    if not piece: raise Error(400, "cut short")
                    f.write(piece); left -= len(piece)
            (engine or shrunk)(source, result, level)
            with open(result, "rb") as f: return f.read()
    finally:
        with _lock: _sending.discard(uid)

def status(uid, job_id):
    with _lock: job = _jobs.get(job_id)
    if not job or job["uid"] != uid: raise Error(404, "no such job")
    return {k: job[k] for k in ("state", "error", "result", "before", "after") if k in job}

def _work():
    while True:
        job = _jobs[_queue.get()]
        job["state"] = "working"
        try: outcome = {"state": "done", **do(job["uid"], job["mail"], job["path"], job["level"], job["word"])}
        except Error as e: outcome = {"state": "failed", "error": e.code}
        except Exception as e:
            print(f"shrink for {job['uid']}: {type(e).__name__}: {str(e)[:200]}", flush=True)
            outcome = {"state": "failed", "error": "upstream"}
        job.update(outcome, at=time.time())

class Files:
    """One person's files through SFTPGo's user API."""
    def __init__(self, base, key):
        self.base, self.key = base, key

    def open(self, route, path, data=None, headers=None, **query):
        url = f"{self.base}/api/v2/user/{route}?{urllib.parse.urlencode({'path': path, **query})}"
        req = urllib.request.Request(url, data=data, method="GET" if data is None else "POST",
                                     headers={"X-SFTPGO-API-KEY": self.key, **(headers or {})})
        try: return urllib.request.urlopen(req, timeout=120)
        except urllib.error.HTTPError as e:
            raise Error(e.code, {403: "forbidden", 404: "not found", 413: "quota"}.get(e.code, "upstream"))

    def listing(self, folder):
        with self.open("dirs", folder) as r: return {e["name"]: e for e in json.load(r) or []}

def shrunk(source, result, level):
    """Have the shrinker rewrite `source` into `result`."""
    with open(source, "rb") as f:
        req = urllib.request.Request(f"{ENGINE}/shrink?level={level}", data=f, method="POST",
                                     headers={"Content-Type": "application/pdf", "Content-Length": str(os.path.getsize(source))})
        try:
            with urllib.request.urlopen(req, timeout=900) as r, open(result, "wb") as out: shutil.copyfileobj(r, out)
        except urllib.error.HTTPError as e:
            try: code = json.load(e)["error"]
            except (ValueError, KeyError): code = "upstream"
            raise Error(422, code)

def convert(files, path, level, word, engine=shrunk):
    folder, name = posixpath.split(path)
    entry = files.listing(folder).get(name)
    if not entry: raise Error(404, "not found")
    if entry.get("size", 0) > LIMIT: raise Error(413, "too large")
    with tempfile.TemporaryDirectory() as tmp:
        source, result = tmp + "/in.pdf", tmp + "/out.pdf"
        with files.open("files", path) as r, open(source, "wb") as f: shutil.copyfileobj(r, f)
        before = os.path.getsize(source)
        if before > LIMIT: raise Error(413, "too large")
        engine(source, result, level)
        after = os.path.getsize(result)
        if after >= before * 0.97: return {"before": before, "after": after}      # not worth a second file
        dest = posixpath.join(folder, copy_name(name, word, files.listing(folder)))
        with open(result, "rb") as f:
            files.open("files/upload", dest, data=f, headers={"Content-Type": "application/octet-stream", "Content-Length": str(after)}).close()
        return {"result": dest, "before": before, "after": after}

def do(uid, mail, path, level, word):
    import connect
    key = connect.issue_key(uid, mail, name=KEY_NAME)
    try: return convert(Files(connect.SFTPGO, key), path, level, word)
    finally: connect.revoke_keys(uid, KEY_NAME)
