"""konbi NEWS: each person's news, behind the webmail's News app (README, "News").

Port 8000: the app's API, with the person's key (Authorization: Bearer), through Bulwark's proxy.
Port 8001: POST /provision, which Bulwark calls (signed with NEWS_PROVISION_SECRET).

Miniflux collects the feeds, one account per person, whose password is derived here. A person's
news is worked on only while they use the app (seen in the last week).
"""
import base64, hashlib, hmac, json, os, re, secrets, threading, time, urllib.parse
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer

import pictures
import explore
import podcasts
from reader import Miniflux, Reader, Shared
from store import Store

MAX_BODY, MAX_AGE = 16 * 1024, 300
PIECE = 16 * 1024 * 1024    # of an episode's sound, in one answer
MAX_OPML = 512 * 1024          # a list of sources to import
EVERY, IDLE = 15 * 60, 7 * 86400
PERSON = re.compile(r"[a-z0-9][a-z0-9._-]{1,63}")


class Refused(Exception):
    def __init__(self, code, error):
        super().__init__(error)
        self.code, self.error = code, error


class Directory:
    """LLDAP, read only."""
    def __init__(self):
        from ldap3 import Server
        self.base = os.environ["LDAP_BASE_DN"]
        self.bind = (os.environ["LDAP_BIND_DN"], os.environ["LDAP_BIND_PASSWORD"])
        self.members = f"cn={os.environ.get('NEWS_MEMBER_GROUP', 'mail')},ou=groups,{self.base}".lower()
        self.server = Server(os.environ.get("LDAP_URL", "ldap://lldap:3890"))

    def _search(self, query):
        from ldap3 import Connection, SUBTREE
        with Connection(self.server, *self.bind, auto_bind=True, receive_timeout=15) as c:
            c.search(f"ou=people,{self.base}", query, SUBTREE, attributes=["uid", "memberOf"])
            return [(str(e.uid), [str(g).lower() for g in (e.memberOf.values if "memberOf" in e else [])]) for e in c.entries]

    def member(self, person):
        from ldap3.utils.conv import escape_filter_chars
        return any(self.members in groups for _, groups in self._search(f"(uid={escape_filter_chars(person)})"))

    def by_mail(self, address):
        from ldap3.utils.conv import escape_filter_chars
        found = self._search(f"(mail={escape_filter_chars(address)})")
        return found[0][0] if len(found) == 1 else ""


class News:
    def __init__(self, folder, directory, miniflux_url, admin_password, secret):
        self.folder, self.directory, self.url, self.secret = folder, directory, miniflux_url, secret
        os.makedirs(os.path.join(folder, "people"), exist_ok=True)
        self.admin = Miniflux(miniflux_url, "news", admin_password)
        self.keys = Store(os.path.join(folder, "keys.json"), (("keys", {}),))
        self.shared = Shared(folder)
        self.readers, self.lock = {}, threading.Lock()
        self.explorer = explore.Explorer(folder)

    def check(self, person):
        if not self.directory.member(person): raise Refused(403, "no access")

    def person_for(self, username):
        name = str(username).strip().lower()
        return self.directory.by_mail(name) if "@" in name else name

    def issue(self, person, app=""):
        """A new key for the person; `app`: another of konbi's apps has its own, so that neither
        cancels the other's."""
        key = "kn_" + secrets.token_urlsafe(32)
        holder = f"{person}|{app}" if app else person
        self.keys.update(lambda d: d["keys"].__setitem__(holder, hashlib.sha256(key.encode()).hexdigest()))
        return key

    def person_of(self, key):
        want = hashlib.sha256(key.encode()).hexdigest()
        return next((p.split("|")[0] for p, h in list(self.keys.data["keys"].items()) if hmac.compare_digest(h, want)), None)

    def password_of(self, person):
        return hmac.new(self.secret, f"miniflux:{person}".encode(), hashlib.sha256).hexdigest()

    def account(self, person):
        """Their Miniflux account, made on first use."""
        user, password = f"u-{person}", self.password_of(person)
        if not any(u["username"] == user for u in self.admin("GET", "/v1/users")):
            self.admin("POST", "/v1/users", {"username": user, "password": password, "is_admin": False})
        return Miniflux(self.url, user, password)

    def reader(self, person):
        with self.lock:
            if person not in self.readers:
                self.readers[person] = Reader(person, os.path.join(self.folder, "people"), self.account(person), self.shared)
            return self.readers[person]

    def use(self, person):
        """The person's reader, noted as in use; their first visit starts the work behind it."""
        r = self.reader(person)
        if time.time() - r.s["seen"] > 3600: r.store.update(lambda s: s.__setitem__("seen", time.time()))
        if not r.ready and not r.pending:
            r.refreshed = time.time()
            r.prepare_behind()
        return r

    def active(self):
        for person in list(self.keys.data["keys"]):
            try:
                with open(os.path.join(self.folder, "people", f"{person}.json")) as f: seen = json.load(f).get("seen", 0)
                if time.time() - seen < IDLE and self.directory.member(person): yield self.reader(person)
            except (OSError, ValueError):
                continue
            except Exception as e:
                print("skipped", person, type(e).__name__, flush=True)

    def sorter(self):
        """Every quarter of an hour, one person after the other."""
        while True:
            for r in self.active():
                if time.time() - r.refreshed >= EVERY:
                    r.refreshed = time.time()
                    r.prepare()
            time.sleep(30)

    def seeker(self):
        """Looking for new sources is slow: it has its own turn, so that sorting never waits for it."""
        while True:
            self.seek()
            time.sleep(20)

    def seek(self):
        """Search for whoever is due: a first visit, a category just added, or a quarter of an hour
        since the last time. Not before their news are sorted: the search starts from them."""
        for r in self.active():
            if not r.ready or r.pending or time.time() - r.sought < EVERY: continue
            r.sought = time.time()
            try: r.discover()
            except Exception as e: print("not searched", r.person, type(e).__name__, str(e)[:200], flush=True)


class Base(BaseHTTPRequestHandler):
    server_version = "konbi-news"
    sys_version = ""
    timeout = 120

    def log_request(self, code="-", size="-"):
        path = self.path.split("?", 1)[0]
        if path != "/healthz": self.log_message("%s %s %s %s", getattr(self, "person", None) or "-", self.command, path[:80], getattr(code, "value", code))

    def log_error(self, form, *args):
        self.log_message("bad request")

    def send(self, code, body, kind="application/json"):
        raw = body if isinstance(body, bytes) else json.dumps(body).encode()
        self.send_response(code)
        self.send_header("Content-Type", kind); self.send_header("Content-Length", str(len(raw)))
        self.send_header("Cache-Control", "no-store"); self.send_header("X-Content-Type-Options", "nosniff")
        self.end_headers(); self.wfile.write(raw)

    def sound(self, url, wanted):
        """A piece of an episode's sound, from its own server: at most PIECE bytes, as a range answer."""
        start, end = 0, None
        found = re.fullmatch(r"bytes=(\d+)-(\d*)", wanted or "")
        if found: start, end = int(found[1]), int(found[2]) if found[2] else None
        end = start + PIECE - 1 if end is None else min(end, start + PIECE - 1)
        try: up = podcasts.open_sound(url, f"bytes={start}-{end}")
        except Exception as e: raise Refused(502, "unavailable") from e
        with up:
            total, skip = None, 0
            got = up.headers.get("Content-Range", "")
            if up.status == 206 and re.search(r"/(\d+)$", got): total = int(re.search(r"/(\d+)$", got)[1])
            elif up.status == 200:                      # no ranges there: read up to the piece and cut
                total, skip = int(up.headers.get("Content-Length") or 0) or None, start
            if total is not None: end = min(end, total - 1)
            if total is not None and start > end: raise Refused(416, "bad range")
            size = end - start + 1
            self.send_response(206 if found else 200)
            self.send_header("Content-Type", up.headers.get_content_type() or "audio/mpeg")
            if total is not None: self.send_header("Content-Range", f"bytes {start}-{end}/{total}")
            self.send_header("Accept-Ranges", "bytes"); self.send_header("Cache-Control", "no-store"); self.send_header("X-Content-Type-Options", "nosniff")
            self.send_header("Content-Length", str(size)); self.end_headers()
            while skip > 0:
                chunk = up.read(min(65536, skip))
                if not chunk: return
                skip -= len(chunk)
            left = size
            while left > 0:
                chunk = up.read(min(65536, left))
                if not chunk: break
                self.wfile.write(chunk); left -= len(chunk)

    def body(self):
        if self.headers.get("Transfer-Encoding"): raise Refused(411, "length required")
        try: n = int(self.headers.get("Content-Length") or 0)
        except ValueError as e: raise Refused(400, "bad length") from e
        if n < 0 or n > (MAX_OPML if self.path == "/opml" else MAX_BODY): raise Refused(413, "too large")
        return self.rfile.read(n)

    def answer(self, work):
        try: work()
        except Refused as e: self.send(e.code, {"error": e.error})
        except BrokenPipeError: pass
        except Exception as e:
            self.log_message("failed: %s %s", type(e).__name__, str(e)[:200])
            self.send(502, {"error": "unavailable"})


def provision_handler(news, secret, origin):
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
                if kind not in ("news/service", "tags/news"): raise Refused(404, "unknown credential")
                person = news.person_for(username)
                if not PERSON.fullmatch(person): raise Refused(403, "no access")
                news.check(person)
                self.person = person
                self.send(200, {"secret": news.issue(person, "tags" if kind == "tags/news" else ""), "origin": origin, "username": person})
            self.answer(work)
    return Provision


def api_handler(news):
    class Api(Base):
        def podcast(self, casts, route, path, args, data):
            text = lambda name: str(data.get(name) or "")[:1000]
            if route == ("GET", "/podcasts"): return self.send(200, casts.shows())
            if route == ("GET", "/podcasts/search"):
                try: return self.send(200, {"found": podcasts.search(args.get("q", ""))})
                except Exception as e: raise Refused(502, "unavailable") from e
            if route == ("POST", "/podcasts"):
                said = casts.add(text("url"))
                return self.send(200, said)
            if route == ("DELETE", "/podcasts"):
                if not casts.remove(args.get("id", "")): raise Refused(404, "not found")
                return self.send(200, {"ok": True})
            if route == ("GET", "/podcast"):
                said = casts.show(args.get("id", ""))
                if not said: raise Refused(404, "not found")
                return self.send(200, said)
            if route == ("GET", "/podcast/cover"):
                found = casts.cover(args.get("id", ""))
                if not found: raise Refused(404, "not found")
                return self.send(200, found, "image/jpeg")
            if route == ("POST", "/podcast/state"):
                try: position = float(data.get("pos") or 0)
                except (TypeError, ValueError) as e: raise Refused(400, "bad request") from e
                if not casts.progress(text("episode"), position, data.get("done") is True): raise Refused(404, "not found")
                return self.send(200, {"ok": True})
            if route == ("GET", "/podcast/audio"):
                url = casts.sound_url(args.get("episode", ""))
                if not url: raise Refused(404, "not found")
                return self.sound(url, self.headers.get("Range"))
            raise Refused(404, "not found")

        def explore(self, r, route, args, data):
            casts = podcasts.Podcasts(r, os.path.join(news.folder, "podcasts"))
            if route == ("GET", "/explore"):
                kind = "podcast" if args.get("kind") == "podcast" else "site"
                shows = {f["feed_url"] for f in casts.mine()} if kind == "podcast" else ()
                followed = {explore.host_of(f.get("site_url") or f["feed_url"]) for f in r.feeds()} | {explore.host_of(x["url"]) for x in r.s["pages"]} if kind == "site" else ()
                return self.send(200, news.explorer.view(kind, args.get("cat", ""), args.get("sub", ""), args.get("lang", ""), args.get("readable") == "1", args.get("q", ""), followed, shows))
            if route == ("POST", "/explore/follow"):
                url, cat = str(data.get("url") or "")[:500], str(data.get("cat") or "")[:100]
                if data.get("kind") == "podcast": return self.send(200, casts.add(url))
                said = r.add_source(url, cat if cat in r.themes() else "", "")
                if said["result"] == "added": r.prepare_behind()
                return self.send(200, said)
            raise Refused(404, "not found")

        def embed(self):
            """Texts to vectors for another service of konbi's (lists-service): the model is here once."""
            import model
            shared = os.environ.get("LISTS_EMBED_SECRET", "")
            if len(shared) < 32 or not hmac.compare_digest(shared.encode(), self.headers.get("X-Lists-Secret", "").encode()):
                raise Refused(401, "unknown key")
            try: texts = json.loads(self.body())["texts"]
            except (ValueError, KeyError, TypeError) as e: raise Refused(400, "bad json") from e
            if not isinstance(texts, list) or len(texts) > 200: raise Refused(400, "bad request")
            vectors = model.embed([str(t)[:500] for t in texts])
            self.send(200, {"vectors": [[round(float(x), 5) for x in v] for v in vectors]})

        def handle_any(self):
            def work():
                self.person = None
                path, _, query = self.path.partition("?")
                if self.command == "GET" and path == "/healthz": return self.send(200, {"ok": True})
                if self.command == "POST" and path == "/embed": return self.embed()
                key = self.headers.get("Authorization", "")
                self.person = news.person_of(key[7:]) if key.startswith("Bearer ") else None
                if not self.person: raise Refused(401, "unknown key")
                news.check(self.person)
                raw = self.body()
                try: data = json.loads(raw) if raw else {}
                except ValueError as e: raise Refused(400, "bad json") from e
                if not isinstance(data, dict): raise Refused(400, "bad json")
                args = dict(urllib.parse.parse_qsl(query))
                route = (self.command, path)
                image = re.fullmatch(r"/image/([0-9a-f]{24})", path)
                if self.command == "GET" and image:
                    found = pictures.get(image[1])
                    if not found: raise Refused(404, "not found")
                    return self.send(200, found, "image/jpeg")
                if self.command == "GET" and path == "/images":
                    # Many small pictures in one answer: a request has a cost of its own through the webmail's proxy.
                    keys = [k for k in (args.get("keys") or "").split(",") if re.fullmatch(r"[0-9a-f]{24}", k)][:24]
                    got = {k: pictures.kept(k) for k in keys}
                    return self.send(200, {k: base64.b64encode(v).decode() for k, v in got.items() if v})
                if path.startswith("/podcast"):
                    return self.podcast(podcasts.Podcasts(news.reader(self.person), os.path.join(news.folder, "podcasts")), route, path, args, data)
                r = news.use(self.person)
                if self.command == "GET" and path == "/news/audio":
                    url = r.sound_of(args.get("entry", ""))
                    if not url: raise Refused(404, "not found")
                    return self.sound(url, self.headers.get("Range"))
                if path.startswith("/explore"):
                    return self.explore(r, route, args, data)
                text = lambda name: str(data.get(name) or "")[:500]
                if route == ("GET", "/count"): return self.send(200, r.count())
                if route == ("GET", "/news"):
                    try: since = float(args.get("since") or 0)
                    except ValueError as e: raise Refused(400, "bad request") from e
                    r.set_language(ui=args.get("ui"))
                    return self.send(200, r.news(args.get("tag"), args.get("unread") == "1", since))
                if route == ("POST", "/read"):
                    urls = data.get("urls")
                    if data.get("all"): return self.send(200, {"count": r.mark_all(data.get("tag") if isinstance(data.get("tag"), str) else None)})
                    if not isinstance(urls, list) or len(urls) > 500 or not all(isinstance(u, str) for u in urls): raise Refused(400, "bad request")
                    return self.send(200, {"count": r.mark(urls, data.get("read") is not False)})
                if route == ("GET", "/feed"):
                    said = r.feed_settings(args.get("id", ""))
                    if not said: raise Refused(404, "not found")
                    return self.send(200, said)
                if route == ("POST", "/feed"):
                    said = r.set_feed(data.get("id"), data)
                    if said is None: raise Refused(404, "not found")
                    if not said: raise Refused(400, "refused value")
                    r.prepare_behind()
                    return self.send(200, {"ok": True})
                if route == ("POST", "/refresh"):
                    r.refresh()
                    return self.send(200, {"ok": True})
                if route == ("GET", "/opml"): return self.send(200, {"opml": r.export_sources()})
                if route == ("POST", "/opml"):
                    count = r.import_sources(str(data.get("opml") or ""))
                    if count is None: raise Refused(400, "not opml")
                    return self.send(200, {"count": count})
                if route == ("GET", "/sources"): return self.send(200, r.sources_view())
                if route == ("GET", "/article"):
                    said = r.translated(args.get("url", ""), args.get("original") == "1", args.get("translate") == "1")
                    if not said: raise Refused(404, "not found")
                    return self.send(200, said)
                if route == ("POST", "/language"):
                    if not r.set_language(text("choice"), text("ui")): raise Refused(400, "bad request")
                    return self.send(200, {"ok": True})
                if route == ("POST", "/tags"):
                    name, state = r.add_tag(text("name"))
                    if state == "added":
                        r.sought = 0.0           # suggestions for it as soon as its news are there
                        r.prepare_behind()
                    return self.send(200, {"name": name, "state": state})
                if route == ("DELETE", "/tags"):
                    if not r.remove_tag(args.get("name", "")): raise Refused(409, "last tag")
                    r.prepare_behind()
                    return self.send(200, {"ok": True})
                if route == ("POST", "/sources"):
                    said = r.add_source(text("url"), text("theme"), text("selector").strip()[:200])
                    if said["result"] == "added": r.prepare_behind()
                    return self.send(200, said)
                if route == ("DELETE", "/sources"):
                    if not r.remove_source(args.get("feed"), args.get("page")): raise Refused(404, "not found")
                    r.prepare_behind()
                    return self.send(200, {"ok": True})
                if route == ("POST", "/offers"):
                    said = r.answer_offer(text("feed"), text("action"))
                    if said["result"] == "added": r.prepare_behind()
                    return self.send(200, said)
                raise Refused(404, "not found")
            self.answer(work)

        do_GET = do_POST = do_DELETE = handle_any
    return Api


def main():
    secret = os.environ.get("NEWS_PROVISION_SECRET", "").encode()
    password = os.environ.get("NEWS_MINIFLUX_PASSWORD", "")
    if len(secret) < 32 or len(password) < 32: raise SystemExit("NEWS_PROVISION_SECRET and NEWS_MINIFLUX_PASSWORD (32 characters or more) are required")
    news = News(os.environ.get("STATE_DIR", "/state"), Directory(), os.environ.get("MINIFLUX_URL", "http://news-miniflux:8080"), password, secret)
    provision = ThreadingHTTPServer(("0.0.0.0", 8001), provision_handler(news, secret, os.environ.get("NEWS_ORIGIN", "http://news-service:8000")))
    for target in (provision.serve_forever, news.sorter, news.seeker, news.explorer.run):
        threading.Thread(target=target, daemon=True).start()
    print("news-service: API on 8000, provisioning on 8001", flush=True)
    ThreadingHTTPServer(("0.0.0.0", 8000), api_handler(news)).serve_forever()


if __name__ == "__main__":
    main()
