"""One person's news: their sources (in their own Miniflux account), tags, sorting and suggestions."""
import base64, hashlib, html, json, math, os, re, threading, time, urllib.error, urllib.parse, urllib.request
from collections import Counter, defaultdict
from concurrent.futures import ThreadPoolExecutor
from datetime import datetime, timezone
from email.utils import parsedate_to_datetime

import numpy as np
from defusedxml import ElementTree as ET

import article
import bridge
import pictures
import sources
import translation
from model import embed
from store import Store

HERE = os.path.dirname(os.path.abspath(__file__))
SAME_STORY = 0.74        # cosine above which two articles tell the same story
SAME_TITLE = 0.55        # and their titles must be close too: long texts on one broad subject look alike
ON_THEME = 0.42          # cosine above which an article is about a theme
MAX_TAGS, MAX_SOURCES = 40, 150
PODCASTS = "Podcasts"     # the Miniflux category of a person's podcasts: kept out of the news
WHOLE = 800              # characters from which an article is taken as whole, not an excerpt
SAMPLE = 6               # articles of a source looked at to tell whether it can be read here
FRAME = 2                # a line also found in this many other articles of its site is the site's
SEEN = 8                 # articles of a site whose lines are remembered
MAX_DONE = 20000         # articles remembered as read
MAX_TRANSLATED = 30000   # characters of an article that are translated: the answer must come in time
# What of a source's settings in Miniflux a person may change, with the longest value taken.
FEED_FIELDS = {"title": 200, "scraper_rules": 500, "rewrite_rules": 500, "blocklist_rules": 500, "keeplist_rules": 500, "user_agent": 200}
DAYS = 14
# Places that are linked everywhere and are not publications to follow.
IGNORED = ("youtube.com youtu.be twitter.com x.com facebook.com instagram.com linkedin.com reddit.com github.com gitlab.com google.com "
           "wikipedia.org wikimedia.org apple.com amazon.com amazon.fr microsoft.com t.me bsky.app tiktok.com archive.org doi.org mastodon.social "
           "gravatar.com wp.com feedburner.com paypal.com liberapay.com patreon.com awin1.com booking.com tradedoubler.com kqzyfj.com "
           "tkqlhce.com anrdoezrs.net jdoqocy.com amzn.to fnac.com cdiscount.com leboncoin.fr getyourguide.com skyscanner.fr").split()
# A tag added by a person is searched in Bing News: the one thing that leaves the server is the tag.
SEARCH = "https://www.bing.com/news/search?"


class Shared:
    """What is the same for everyone: facts about articles, computed once."""
    def __init__(self, folder):
        self.paid = Store(os.path.join(folder, "paid.json"), (("paid", {}),))
        self.whole = Store(os.path.join(folder, "whole.json"), (("whole", {}), ("lines", {})))
        self.places = Store(os.path.join(folder, "places.json"), (("places", {}),))
        self.vectors, self.title_vectors, self.links = {}, {}, {}      # by article address
        self.translator = translation.Translator(translation.Models(os.environ.get("MT_DIR", "/mt")))

    def trim(self):
        for cache, most in ((self.vectors, 20000), (self.title_vectors, 20000), (self.links, 4000)):
            while len(cache) > most: cache.pop(next(iter(cache)), None)

    def mark_paid(self, urls):
        ask = [u for u in urls if u not in self.paid.data["paid"]]
        with ThreadPoolExecutor(5) as pool:
            found = {u: r for u, r in zip(ask, pool.map(sources.check_article, ask)) if r is not None}
        if found:
            def change(d):
                d["paid"].update(found)
                while len(d["paid"]) > 30000: d["paid"].pop(next(iter(d["paid"])))
            self.paid.update(change)
        return len(found)

    def seen(self, url, blocks):
        """Remember an article's lines, by site."""
        host, found = host_of(url), sorted({line_key(b) for b in blocks if framing(b)})
        def change(d):
            site = d["lines"].setdefault(host, {})
            site.pop(url, None); site[url] = found
            while len(site) > SEEN: site.pop(next(iter(site)))
        self.whole.update(change)

    def unframe(self, url, blocks):
        """Without the lines that other articles of the same site have too."""
        others = [set(v) for u, v in self.whole.data["lines"].get(host_of(url), {}).items() if u != url]
        return [b for b in blocks if not (framing(b) and sum(line_key(b) in o for o in others) >= FRAME)]

    def knows(self, url):
        return url in self.whole.data["whole"] and url in self.whole.data["lines"].get(host_of(url), {})

    def place(self, word):
        """sources.place, asked once; None also when it can't be asked now."""
        known = self.places.data["places"]
        if word not in known:
            try: names = sources.place(word)
            except Exception as e:
                print("place not asked", type(e).__name__, flush=True)
                return None
            self.places.update(lambda d: d["places"].__setitem__(word, names))
            time.sleep(1)                    # OpenStreetMap asks for no more than one a second
        return self.places.data["places"][word]

    def keep_whole(self, url, whole):
        def change(d):
            d["whole"][url] = whole
            while len(d["whole"]) > 30000: d["whole"].pop(next(iter(d["whole"])))
        self.whole.update(change)

    def is_paid(self, url):
        return bool(self.paid.data["paid"].get(url))


def host_of(url):
    try: h = (urllib.parse.urlsplit(url).hostname or "").lower()
    except ValueError: return ""
    return h[4:] if h.startswith("www.") else h


def site_of(url):
    u = urllib.parse.urlsplit(url)
    return f"{u.scheme}://{u.netloc}/" if u.scheme in ("http", "https") else ""


def path_key(url):
    """A site, or a section of one: actu.fr/paris and actu.fr/lyon are two sources."""
    u = urllib.parse.urlsplit(url)
    return u.netloc.removeprefix("www.") + u.path.rstrip("/")


def named(words, text):
    """Whether one of the theme's words is in the text, at the start of a word."""
    return any(re.search(r"(?<!\w)" + re.escape(w), text) for w in words)


def when(entry):
    return datetime.fromisoformat(entry["published_at"].replace("Z", "+00:00")).timestamp()


def search_feed(tag):
    return SEARCH + urllib.parse.urlencode({"q": tag, "format": "rss", "setlang": "fr", "cc": "fr"})


def words_of(page):
    p = sources.parse(page)
    return " ".join(p.words), [h for h, _ in p.links]


def picture_of(entry):
    """The address of an article's picture, as its feed gives it."""
    for x in entry.get("enclosures") or []:
        if x.get("mime_type", "").startswith("image/") and x["url"].startswith(("http://", "https://")): return x["url"]
    for tag in re.findall(r"<img[^>]*>", entry.get("content") or ""):
        src = re.search(r'\ssrc="(https?://[^"]+)"', tag)
        if src and not re.search(r'pixel|gravatar|emoji|feedburner|doubleclick|\.gif|(width|height)="1"', tag, re.I):
            return html.unescape(src[1])
    return None


def link_of(node):
    for c in node:
        if c.tag.rsplit("}", 1)[-1] == "link" and c.get("rel", "alternate") == "alternate":
            return (c.get("href") or c.text or "").strip()
    return ""


def feed_items(raw):
    """(title, summary, date, link) of a feed's first entries."""
    items = []
    for node in ET.fromstring(raw).iter():
        if node.tag.rsplit("}", 1)[-1] not in ("item", "entry"): continue
        parts = {c.tag.rsplit("}", 1)[-1]: (c.text or "") for c in node}
        title = parts.get("title", "").strip()
        if title:
            items.append((title, words_of(parts.get("description") or parts.get("summary") or "")[0][:300],
                          parts.get("pubDate") or parts.get("updated") or parts.get("published") or "", link_of(node)))
    return items[:15]


def age_days(text):
    for read in (parsedate_to_datetime, lambda t: datetime.fromisoformat(t.replace("Z", "+00:00"))):
        try:
            d = read(text.strip())
            return (datetime.now(timezone.utc) - (d if d.tzinfo else d.replace(tzinfo=timezone.utc))).days
        except (ValueError, TypeError, AttributeError): pass
    return None


def catalog():
    with open(os.path.join(HERE, "catalog.txt")) as f:
        return [line.split(None, 1) for line in f.read().splitlines() if line.startswith("http")]


class Miniflux:
    def __init__(self, url, user, password):
        self.url, self.auth = url, "Basic " + base64.b64encode(f"{user}:{password}".encode()).decode()

    def __call__(self, method, path, body=None, raw_answer=False):
        req = urllib.request.Request(self.url + path, method=method, data=None if body is None else json.dumps(body).encode(),
                                     headers={"Authorization": self.auth, "Content-Type": "application/json"})
        with urllib.request.urlopen(req, timeout=100) as r:
            raw = r.read()
            if raw_answer: return raw.decode(errors="replace")
            return json.loads(raw) if raw else None


class Reader:
    DEFAULTS = (("started", False), ("pages", []), ("removed", []), ("read", {}), ("proposals", {}), ("tested", {}), ("ignored", []),
                ("tags", []), ("untagged", []), ("seen", 0.0), ("done", {}), ("drop", {}),
                ("lang", "auto"), ("ui", "en"))

    def __init__(self, person, folder, miniflux, shared):
        self.person, self.miniflux, self.shared = person, miniflux, shared
        self.store = Store(os.path.join(folder, f"{person}.json"), self.DEFAULTS)
        self.articles, self.ready, self.pending, self.refreshed = [], False, 0, 0.0
        self.sought = 0.0            # when new sources were last looked for
        self.lock, self.sorting, self.preparing = threading.Lock(), threading.Lock(), threading.Lock()
        self.opened = {}             # the articles read lately, by address

    @property
    def s(self): return self.store.data

    # --- tags ---

    def themes(self):
        """The themes of themes.json and the person's tags, less those they removed."""
        with open(os.path.join(HERE, "themes.json")) as f: built = json.load(f)
        built.update({n: {"text": f"actualité sur {n}", "words": [n.lower()]} for n in self.s["tags"]})
        return {n: t for n, t in built.items() if n not in self.s["untagged"]}

    def feeds(self):
        """The sources followed for the news: the podcasts (their own category, podcasts.py) are not among them."""
        return [f for f in self.miniflux("GET", "/v1/feeds") if (f.get("category") or {}).get("title") != PODCASTS]

    def category(self, theme):
        categories = {c["title"]: c["id"] for c in self.miniflux("GET", "/v1/categories")}
        if not theme: return min(categories.values())
        return categories[theme] if theme in categories else self.miniflux("POST", "/v1/categories", {"title": theme})["id"]

    def add_tag(self, name):
        """(the tag's name, "added" / "known" / "refused")."""
        name = " ".join(str(name).split())[:40]
        if not name or name.lower() in ("all", "tout", PODCASTS.lower()) or len(self.themes()) >= MAX_TAGS: return name, "refused"
        for old in self.themes():
            if old.lower() == name.lower(): return old, "known"
        try: self.miniflux("POST", "/v1/feeds", {"feed_url": search_feed(name), "category_id": self.category(name)})
        except Exception as e: print("search not subscribed", type(e).__name__, flush=True)
        with open(os.path.join(HERE, "themes.json")) as f: builtin = set(json.load(f))
        def change(s):
            if name in s["untagged"]: s["untagged"].remove(name)
            if name not in builtin and name not in s["tags"]: s["tags"].append(name)
        self.store.update(change)
        return name, "added"

    def remove_tag(self, name):
        if name not in self.themes() or len(self.themes()) < 2: return False
        for f in self.feeds():
            if f["feed_url"] == search_feed(name): self.miniflux("DELETE", f"/v1/feeds/{f['id']}")
        self.store.update(lambda s: s["tags"].remove(name) if name in s["tags"] else s["untagged"].append(name))
        return True

    # --- sources ---

    def start(self):
        """A new person gets the starting sources; one about a single thing sits in its theme's category."""
        if self.s["started"]: return
        have = {f["feed_url"] for f in self.feeds()}
        with open(os.path.join(HERE, "feeds.txt")) as f: lines = f.read().splitlines()
        for line in lines:
            url, _, theme = line.strip().partition(" ")
            if not url.startswith("http") or url in have or url in self.s["removed"]: continue
            try: self.miniflux("POST", "/v1/feeds", {"feed_url": url, "category_id": self.category(theme), "crawler": False})
            except Exception as e: print("feed refused", url, type(e).__name__, flush=True)
        self.store.update(lambda s: s.__setitem__("started", True))

    def follow(self, feed, theme, enough=1):
        """Subscribe to a feed, unless it is mostly paid. None when a made feed gives too little."""
        try: items = feed_items(bridge.fetch(feed) if bridge.ours(feed) else sources.fetch(feed)[0])
        except Exception: items = []
        if bridge.ours(feed) and len(items) < enough: return None
        video = is_video_feed(feed)                # a channel's videos have no text: not judged as articles
        share, read = (0, {}) if video else sources.paid_share([i[3] for i in items if i[3].startswith("http")])
        if share >= sources.PAID: return {"result": "paid", "share": round(share * 100)}
        try: made = self.miniflux("POST", "/v1/feeds", {"feed_url": feed, "category_id": self.category(theme)})
        except Exception: return {"result": "already" if any(f["feed_url"] == feed for f in self.feeds()) else "refused"}
        if not video and excerpts(self.readable(self.newest(made["feed_id"]))):
            self.miniflux("DELETE", f"/v1/feeds/{made['feed_id']}")
            return {"result": "excerpt"}
        self.store.update(lambda s: feed in s["removed"] and s["removed"].remove(feed))
        return {"result": "added", "share": round(share * 100), "checked": bool(read)}

    def add_source(self, address, theme="", selector=""):
        """Follow a site: by its feed, else through RSS-Bridge, else by reading its page ourselves."""
        url = str(address).strip()
        if "://" not in url: url = "https://" + url
        if theme not in self.themes(): theme = ""
        if len(url) > 500 or not sources.public(url): return {"result": "private"}
        if sources.known_paid(url): return {"result": "paid"}
        if len(self.feeds()) + len(self.s["pages"]) >= MAX_SOURCES: return {"result": "full"}
        if selector:
            url = self.landed(url)
            try:
                feed = bridge.css(url, selector)
                links = [i[3] for i in feed_items(bridge.fetch(feed)) if i[3].startswith("http")]
                feed = bridge.css(url, selector, content=bridge.content_of(sources.text_of(links[0])[0]))
            except Exception:
                return {"result": "selector"}
            return self.follow(feed, theme) or {"result": "selector"}
        try: feed, _ = sources.find_feed(url)
        except Exception: feed = None
        if feed: return self.follow(feed, theme)
        special = bridge.detect(url)
        said = self.follow(special, theme) if special else None
        if said: return said
        url = self.landed(url)
        try: found = {u: a for u, a in sources.read_site(url, {}, 12).items() if a}
        except Exception: found = {}
        if len(found) < 3: return {"result": "nothing"}
        share = sum(a["paid"] for a in found.values()) / len(found)
        if share >= sources.PAID: return {"result": "paid", "share": round(share * 100)}
        if excerpts(self.readable([(a["url"], None, a["title"]) for a in list(found.values())[:SAMPLE]])): return {"result": "excerpt"}
        try:
            made = bridge.css(url, pattern=bridge.pattern_of(list(found)), content=bridge.content_of(sources.text_of(next(iter(found)))[0]))
            said = self.follow(made, theme, 3)
        except Exception:
            said = None
        if said: return said
        if any(x["url"] == url for x in self.s["pages"]): return {"result": "refused"}
        self.store.update(lambda s: (s["pages"].append({"url": url, "name": host_of(url), "theme": theme}), s["read"].update({url: found})))
        return {"result": "added", "share": round(share * 100), "checked": True}

    def landed(self, url):
        """Where the address leads: RSS-Bridge does not follow every redirect."""
        try: return sources.text_of(url)[1]
        except Exception: return url

    def remove_source(self, feed=None, page=None):
        if page:
            self.store.update(lambda s: (s.__setitem__("pages", [x for x in s["pages"] if x["url"] != page]), s["read"].pop(page, None)))
            return True
        found = next((f for f in self.feeds() if str(f["id"]) == str(feed)), None)
        if not found: return False
        self.miniflux("DELETE", f"/v1/feeds/{found['id']}")
        self.store.update(lambda s: s["removed"].append(found["feed_url"]))
        return True

    # --- the settings Miniflux keeps for a source ---

    def own_feed(self, feed):
        return next((f for f in self.feeds() if str(f["id"]) == str(feed) and not f["feed_url"].startswith(SEARCH)), None)

    def feed_settings(self, feed):
        f = self.own_feed(feed)
        if not f: return None
        return {"feed": f["id"], "address": f["feed_url"] if not bridge.ours(f["feed_url"]) else "", "theme": f["category"]["title"],
                "disabled": f["disabled"], "error": f.get("parsing_error_message") or "",
                **{k: f.get(k) or "" for k in FEED_FIELDS}, "hide_lines": self.s["drop"].get(str(f["id"]), "")}

    def set_feed(self, feed, data):
        """None for a feed that is not one's own; False when Miniflux refuses a value."""
        f = self.own_feed(feed)
        if not f: return None
        change = {k: str(data[k]).strip()[:n] for k, n in FEED_FIELDS.items() if k in data}
        if not change.get("title", True): del change["title"]
        if "disabled" in data: change["disabled"] = bool(data["disabled"])
        if "theme" in data: change["category_id"] = self.category(data["theme"] if data["theme"] in self.themes() else "")
        lines = str(data["hide_lines"]).strip()[:500] if "hide_lines" in data else None
        if lines and not article.expression(lines): return False
        try: self.miniflux("PUT", f"/v1/feeds/{f['id']}", change)
        except urllib.error.HTTPError as e:
            if e.code == 400: return False
            raise
        if lines is not None:
            self.store.update(lambda s: s["drop"].update({str(f["id"]): lines}) if lines else s["drop"].pop(str(f["id"]), None))
        self.opened.clear()
        return True

    def refresh(self):
        """Miniflux fetches every source now; the news are sorted again once it had the time."""
        self.miniflux("PUT", "/v1/feeds/refresh")
        self.prepare_behind(45)

    def export_sources(self):
        return self.miniflux("GET", "/v1/export", raw_answer=True)

    def import_sources(self, opml):
        """Follow the feeds of an OPML file, behind the answer. None when it is not one; else how many."""
        try: root = ET.fromstring(opml)
        except Exception: return None
        have = {f["feed_url"] for f in self.feeds()}
        wanted = {}
        def walk(node, folder):
            url = (node.get("xmlUrl") or "").strip()
            if url.startswith(("http://", "https://")) and not url.startswith(SEARCH) and not bridge.ours(url) and url not in have:
                wanted.setdefault(url, folder)
            for child in node: walk(child, folder if url else node.get("title") or node.get("text") or folder)
        walk(root, "")
        wanted = list(wanted.items())[:max(0, MAX_SOURCES - len(have) - len(self.s["pages"]))]
        if wanted:
            self.pending += 1
            threading.Thread(target=self.follow_all, args=(wanted,), daemon=True).start()
        return len(wanted)

    def follow_all(self, wanted):
        try:
            themes = self.themes()
            for url, folder in wanted:
                if sources.known_paid(url): continue
                try:
                    final = sources.fetch(url)[1]          # public addresses only, redirects included
                    self.miniflux("POST", "/v1/feeds", {"feed_url": final, "category_id": self.category(folder if folder in themes else "")})
                    self.store.update(lambda s: url in s["removed"] and s["removed"].remove(url))
                except Exception as e:
                    print("feed not imported", type(e).__name__, flush=True)
            self.prepare()
        finally:
            self.pending -= 1

    def vet(self):
        """A source that is mostly paid goes, and one whose articles can't be read here. How many."""
        gone = 0
        for f in self.feeds():
            url = f["feed_url"]
            if url.startswith(SEARCH) or f.get("disabled"): continue
            entries = self.miniflux("GET", f"/v1/feeds/{f['id']}/entries?limit=10&order=published_at&direction=desc")["entries"]
            read = [self.shared.paid.data["paid"].get(e["url"]) for e in entries]
            read = [r for r in read if r is not None]
            why = "paid" if len(read) >= 4 and sum(read) / len(read) >= sources.PAID else None
            if is_video_feed(url): continue
            if sources.known_paid(f["site_url"]) or sources.known_paid(url): why = "paid"
            # one article or two don't tell enough about a source to remove it
            if not why and len(entries) >= 3 and excerpts(self.readable([(e["url"], e["id"], e["title"]) for e in entries[:SAMPLE]])): why = "excerpt"
            if why:
                self.miniflux("DELETE", f"/v1/feeds/{f['id']}")
                self.store.update(lambda s: s["removed"].append(url))
                print("source removed", why, f["title"], flush=True)
                gone += 1
        for page in list(self.s["pages"]):
            found = [a for a in self.s["read"].get(page["url"], {}).values() if a and not a["paid"]]
            if len(found) >= 3 and excerpts(self.readable([(a["url"], None, a["title"]) for a in found[:SAMPLE]])):
                self.remove_source(page=page["url"])
                print("source removed excerpt", page["name"], flush=True)
                gone += 1
        return gone

    # --- articles ---

    def unwrap(self, entry):
        """A search result as an article of its own site, without the engine's redirect."""
        if not entry["feed"].get("feed_url", "").startswith(SEARCH): return entry
        u = urllib.parse.urlsplit(entry["url"])
        real = urllib.parse.parse_qs(u.query).get("url", [""])[0] if (u.hostname or "").endswith("bing.com") else entry["url"]
        if not real.startswith(("http://", "https://")): real = entry["url"]
        return {**entry, "url": real, "search": entry["feed"]["category"]["title"], "feed": {**entry["feed"], "title": host_of(real)}}

    def page_entries(self):
        """The articles of the sources without a feed, shaped like Miniflux's."""
        out = []
        for source in list(self.s["pages"]):
            known = dict(self.s["read"].get(source["url"], {}))
            try: found = sources.read_site(source["url"], known)
            except Exception: found = known
            self.store.update(lambda s: s["read"].update({source["url"]: found}))
            for link, a in found.items():
                if a and not a["paid"]:
                    out.append({"url": a["url"], "title": a["title"], "content": html.escape(a["text"]), "links": a["links"],
                                "published_at": datetime.fromtimestamp(a["at"], timezone.utc).isoformat(),
                                "feed": {"title": source["name"], "feed_url": source["url"], "category": {"title": source["theme"] or "All"}}})
        return out

    def forget(self):
        """Nothing about a piece of news is kept past two weeks (Miniflux drops the articles itself)."""
        limit = time.time() - DAYS * 86400
        old = [u for u, at in self.s["done"].items() if at < limit]
        gone = [(page, u) for page, found in self.s["read"].items() for u, a in found.items() if a and a["at"] < limit]
        if not old and not gone: return
        def change(s):
            for u in old: s["done"].pop(u, None)
            for page, u in gone: s["read"][page][u] = {}      # still listed on its page: not read again
        self.store.update(change)

    def sort(self):
        with self.sorting:
            self.forget()
            entries = self.miniflux("GET", "/v1/entries?limit=1000&order=published_at&direction=desc")["entries"]
            entries = [e for e in entries if ((e.get("feed") or {}).get("category") or {}).get("title") != PODCASTS]
            entries = [self.unwrap(e) for e in entries + self.page_entries() if time.time() - when(e) < DAYS * 86400]
            entries = [e for e in entries if not (e.get("search") and sources.known_paid(e["url"])) and not self.shared.is_paid(e["url"])]
            entries = sorted({e["url"]: e for e in entries}.values(), key=when, reverse=True)
            shared = self.shared
            parsed = {e["url"]: words_of(e.get("content")) for e in entries}
            new = [e for e in entries if e["url"] not in shared.vectors]
            for e, v in zip(new, embed([f"{e['title']}. {parsed[e['url']][0][:400]}" for e in new])): shared.vectors[e["url"]] = v
            for e, v in zip(new, embed([e["title"] for e in new])): shared.title_vectors[e["url"]] = v
            wished = self.themes()
            names = list(wished)
            theme_vectors = embed([t["text"] for t in wished.values()])
            broad = {i for i, n in enumerate(names) if wished[n].get("broad")}
            narrow = [i for i in range(len(names)) if i not in broad]
            out, stories = [], []
            for e in entries:
                v, tv = shared.vectors[e["url"]], shared.title_vectors[e["url"]]
                sims = theme_vectors @ v
                a = {"title": e["title"], "url": e["url"], "feed": e["feed"]["title"], "at": when(e), "search": e.get("search"),
                     "links": e.get("links") or parsed[e["url"]][1], "img": picture_of(e),
                     "id": e.get("id"), "feed_id": e["feed"].get("id"), "lead": " ".join(parsed[e["url"]][0].split())[:600]}
                a["lang"] = translation.detect(f"{a['title']} {a['lead']}")
                a["theme"], a["score"] = choose(e["feed"]["category"]["title"], e["title"].lower(), sims, names, wished, narrow, broad)
                # the same story: close enough to the first article of an earlier group, within three days
                for story, first_v, first_tv in stories:
                    if abs(story[0]["at"] - a["at"]) < 3 * 86400 and float(first_v @ v) >= SAME_STORY and float(first_tv @ tv) >= SAME_TITLE:
                        story.append(a); break
                else:
                    stories.append(([a], v, tv))
                out.append(a)
            for n, (story, _, _) in enumerate(stories):
                for a in story: a["story"] = n
            with self.lock:
                self.articles, self.ready = out, True
            shared.trim()
            return out, theme_vectors

    def prepare(self):
        """Sort at once with what is known, then look for paid articles and sort again without them."""
        self.pending += 1
        try:
            with self.preparing:
                self.start()
                out, _ = self.sort()
                for tag in (None, *self.themes()): self.news(tag, True)  # asks for the pictures shown
                paid = self.shared.mark_paid([a["url"] for a in out])
                if self.vet() or paid:
                    self.sort()
                    for tag in (None, *self.themes()): self.news(tag, True)
        except Exception as e:
            print("not sorted", self.person, type(e).__name__, str(e)[:200], flush=True)
        finally:
            self.pending -= 1

    def prepare_behind(self, delay=0):
        """Busy from this very call on: the page that asked looks again until it is done."""
        def run():
            try: self.prepare()
            finally: self.pending -= 1
        self.pending += 1
        later = threading.Timer(delay, run)
        later.daemon = True
        later.start()

    # --- suggestions ---

    def judge(self, url, theme_vectors, names, wished, about=(), own=None):
        """The feed of a site if it is alive and free, with how much of it is on one's themes; else None."""
        feed, _ = sources.find_feed(url)
        if not feed: return None
        items = feed_items(sources.fetch(feed)[0])
        ages = [x for x in (age_days(i[2]) for i in items) if x is not None]
        # a blog is written less often than a news site
        if len(items) < 3 or (ages and min(ages) > (120 if about else 60)): return None
        sims = embed([f"{t}. {d}" for t, d, _, _ in items]) @ theme_vectors.T
        # an article is on a theme when it is close to it in meaning, or its title holds one of its words
        on = np.array([[sims[k][i] >= ON_THEME or named(wished[n]["words"], items[k][0].lower()) for i, n in enumerate(names)]
                       for k in range(len(items))])
        if sources.paid_share([i[3] for i in items if i[3]][:6])[0] >= sources.PAID: return None
        if excerpts([self.page_whole(i[3], i[0]) for i in items[:3] if i[3].startswith("http")]): return None
        # how much of a blog found for a place speaks of it, under one of its names
        there = sum(named([n.lower() for n in about], f"{t} {d}".lower()) for t, d, _, _ in items) / len(items) if about else None
        theme = names[int(np.argmax(on.sum(axis=0) + 0.01 * sims.mean(axis=0)))]
        # a site found through a category of one's own stays there if it speaks of it at all often: a
        # retrogaming site is also about video games
        part = float(on[:, names.index(own)].mean()) if own in names else 0.0
        if part >= 0.2: theme = own
        return {"feed": feed, "own": part, "there": there, "lang": language_of(f"{t}. {d}" for t, d, _, _ in items), "share": float(on.any(axis=1).mean()),
                "theme": theme, "titles": [t for t, _, _, _ in items[:3]]}

    def page_whole(self, url, title):
        try: return article.length(article.clean(article.tidy(page_blocks(url), title))) >= WHOLE
        except Exception: return False

    def followed_hosts(self):
        feeds = self.feeds()
        hosts = {host_of(f["site_url"]) for f in feeds} | {host_of(f["feed_url"]) for f in feeds if not bridge.ours(f["feed_url"])}
        return hosts | {host_of(x["url"]) for x in self.s["pages"]} | {host_of(u) for u in self.s["removed"]} | set(self.s["ignored"])

    def discover(self):
        """New suggestions: the catalog, and the sites the articles on one's themes link to."""
        with self.lock: articles = list(self.articles)
        wished = self.themes()
        names = list(wished)
        theme_vectors = embed([t["text"] for t in wished.values()])
        known = self.followed_hosts()
        cited, about = defaultdict(dict), defaultdict(lambda: defaultdict(int))
        # Feeds often give a summary only: the whole text of the articles on one's themes has the links.
        by_theme = defaultdict(list)
        for a in sorted(articles, key=lambda a: -a["score"]):
            if a["theme"] and not a["search"]: by_theme[a["theme"]].append(a)
        for a in [a for best in by_theme.values() for a in best[:30] if a["url"] not in self.shared.links]:
            try: self.shared.links[a["url"]] = words_of(sources.text_of(a["url"])[0])[1]
            except Exception: self.shared.links[a["url"]] = []
        for a in articles:
            if not a["theme"]: continue
            own = host_of(a["url"])
            if a["search"] and own not in known: cited[own][a["url"]] = a["search"]; about[own][a["search"]] += 1
            for link in a["links"] + self.shared.links.get(a["url"], []):
                h = host_of(urllib.parse.urljoin(a["url"], link))
                if h and h != own and h not in known and not any(h == i or h.endswith("." + i) for i in IGNORED):
                    cited[h][a["url"]] = a["feed"]; about[h][a["theme"]] += 1
        old = {p["host"] for p in list(self.s["proposals"].values()) if "lang" not in p}     # judged before languages
        due = lambda key: key in old or time.time() - self.s["tested"].get(key, 0) > 7 * 86400
        # The most cited candidates of every theme: the talkative themes do not take all the places.
        queues = defaultdict(list)
        for host, by in sorted(cited.items(), key=lambda c: (-len(set(c[1].values())), -len(c[1]))):
            mine = [t for t in about[host] if t in self.s["tags"]]
            if due(host): queues[max(mine or about[host], key=about[host].get)].append(host)
        wanted = [(path_key(u), u, t) for u, t in catalog() if t in names and due(path_key(u)) and host_of(u) not in known]
        wanted += [(h, f"https://{h}/", None) for hosts in queues.values() for h in hosts[:10]]
        # a category one added, and one that is a place, get the blogs about it too, looked for first;
        # a place goes by its names in a few languages
        subjects = {t: self.shared.place(t) or ([t] if t in self.s["tags"] else None) for t in names}
        subjects = {t: names_of for t, names_of in sorted(subjects.items(), key=lambda x: x[0] not in self.s["tags"]) if names_of}
        found_blogs = []
        for theme, names_of in subjects.items():
            fresh = [u for u in sources.blogs(names_of) if host_of(u) not in known and due(path_key(u))
                     and not any(host_of(u) == i or host_of(u).endswith("." + i) for i in IGNORED)]
            found_blogs += [(path_key(u), u, theme) for u in fresh[:20]]
        about_subject = {key: subjects[theme] for key, _, theme in found_blogs}
        # the person's own categories first: they are the ones with nothing yet
        added = [t for t in self.s["tags"] if t in names]
        sought_for = {h: max((t for t in about[h] if t in added), key=about[h].get) for h in about if any(t in added for t in about[h])}
        wanted.sort(key=lambda w: w[0] not in sought_for)
        for key, url, theme in found_blogs + wanted:
            if sources.known_paid(url): continue
            subject = about_subject.get(key, ())
            own = sought_for.get(key)
            try: found = self.judge(url, theme_vectors, names, wished, subject, own)
            except Exception: found = None
            # a site picked by hand need not speak of its theme in every title; a cited one must
            # a blog must speak of its subject; a site picked by hand need not name its theme in every
            # title; a cited one must be on one's themes
            if found and ((found["there"] >= 0.25) if subject else (theme or found["share"] >= 0.3 or found["own"] >= 0.2)):
                if subject: found.update(blog=True, share=found["there"])
                by = cited.get(host_of(url), {})
                found.update(host=key, theme=theme or found["theme"], cited=len(by), by=sorted(set(by.values())),
                             rank=found["share"] + math.log(1 + len(by) + 2 * len(set(by.values()))))
                self.store.update(lambda s: s["proposals"].update({found["feed"]: found}))
            self.store.update(lambda s: s["tested"].update({key: time.time()}))

    def suggestions(self, feeds):
        have = {f["feed_url"] for f in feeds} | set(self.s["removed"])
        gone = set(self.s["ignored"])
        return sorted((p for p in list(self.s["proposals"].values()) if p["feed"] not in have and p["host"] not in gone),
                      key=lambda p: -p["rank"])

    def answer_offer(self, feed, action):
        """Only what was proposed can be added or set aside from here."""
        p = self.s["proposals"].get(feed)
        if not p: return {"result": "refused"}
        if action == "ignore":
            self.store.update(lambda s: s["ignored"].append(p["host"]))
            return {"result": "ignored"}
        said = self.add_source(p["feed"], p["theme"])
        if said["result"] in ("added", "paid"): self.store.update(lambda s: s["proposals"].pop(p["feed"], None))
        return said

    # --- the language read in ---

    def language(self):
        """The language news are translated into, or None to leave them as written."""
        choice = self.s["lang"]
        to = self.s["ui"] if choice == "auto" else choice
        return to if to in translation.LANGUAGES else None

    def set_language(self, choice=None, ui=None):
        """`choice`: what the person picked; `ui`: the webmail's language, which "auto" follows."""
        if choice is not None and choice not in translation.CHOICES: return False
        change = {}
        if choice is not None: change["lang"] = choice
        if ui: change["ui"] = str(ui).split("-")[0].lower()[:8]
        if any(self.s[k] != v for k, v in change.items()): self.store.update(lambda s: s.update(change))
        return True

    # --- what the app shows ---

    def mark(self, urls, read):
        """Articles of one's news as read, or unread again, with the other tellings of their
        stories: a story is read once."""
        with self.lock: articles = list(self.articles)
        stories = {a["story"] for a in articles if a["url"] in set(urls)}
        urls = [a["url"] for a in articles if a["story"] in stories]
        def change(s):
            for u in urls:
                if read: s["done"][u] = time.time()
                else: s["done"].pop(u, None)
            while len(s["done"]) > MAX_DONE: s["done"].pop(next(iter(s["done"])))
        if urls: self.store.update(change)
        return len(urls)

    def mark_all(self, tag=None):
        """Everything under a tag, or everything, as read: the other tellings of its stories too."""
        with self.lock: articles = list(self.articles)
        stories = {a["story"] for a in articles if tag is None or a["theme"] == tag}
        return self.mark([a["url"] for a in articles if a["story"] in stories], True)

    def news(self, tag=None, unread=False, since=None):
        """The stories told by several sources first, then the rest, one tag after the other.
        `unread`: without what was read before `since` (a page's arrival), so that what is read
        there stays in its list until the next visit."""
        with self.lock: articles, ready = list(self.articles), self.ready
        names = list(self.themes())
        if tag not in names: tag = None
        now = time.time()
        stories = defaultdict(list)
        for a in articles: stories[a["story"]].append(a)
        rank = lambda a: a["score"] - 0.12 * (now - a["at"]) / 86400
        done = self.s["done"]
        read_at = lambda s: min((done[a["url"]] for a in s if a["url"] in done), default=None)
        themes = lambda s: {a["theme"] for a in s if a["theme"] in names}
        since = since or now
        mine = [s for s in stories.values() if tag is None or tag in themes(s)]
        to, translator, wanted = self.language(), self.shared.translator, []
        if unread: mine = [s for s in mine if (read_at(s) or since) >= since]
        outlets = lambda s: {a["feed"] for a in s}

        def shown(s):
            first = max(s, key=rank)
            others = [a for a in s if a is not first][:3]
            pictures.want(first, others)
            def brief(a):
                line = {"title": a["title"], "url": a["url"], "source": a["feed"], "lang": a.get("lang"), "site": site_of(a["url"]), "read": read_at(s) is not None}
                if translator.can(a.get("lang"), to):
                    wanted.append((a["title"], a["lang"], to))
                    said = translator.get(a["title"], a["lang"], to)
                    if said: line.update(title=said, original=a["title"])
                return line
            return {**brief(first), "at": int(first["at"]), "theme": first["theme"], "themes": sorted(themes(s)), "count": len(outlets(s)),
                    "image": pictures.have(first["url"]), "others": [brief(a) for a in others]}

        top = sorted((s for s in mine if len(outlets(s)) > 1 and now - max(a["at"] for a in s) < 2 * 86400),
                     key=lambda s: (-len(outlets(s)), -max(a["at"] for a in s)))[:5]
        headlines = []
        for s in top:                    # first, so that their pictures are the first fetched
            line = shown(s)
            headlines.append({**line, "image": pictures.have_large(line["url"])})
        # then every other story, one category after the other
        queues = defaultdict(list)
        for s in sorted(mine, key=lambda s: -max(map(rank, s))):
            if s in top: continue
            theme = tag or max(s, key=rank)["theme"]
            queues[theme if theme in names else ""].append(s)
        picks, turn = [], 0
        while any(turn < len(q) for q in queues.values()):
            picks += [shown(queues[t][turn]) for t in (*names, "") if turn < len(queues.get(t, ()))]
            turn += 1
        # the counts are of the lines left to read, in each category and in all
        left = [s for s in stories.values() if read_at(s) is None]
        count = defaultdict(int)
        for s in left:
            for theme in themes(s): count[theme] += 1
        return {"ready": ready, "since": since, "busy": self.pending > 0, "tag": tag, "total": len(left),
                "language": {"choice": self.s["lang"], "to": to}, "translating": translator.want(wanted),
                "tags": [{"name": n, "count": count[n]} for n in names], "top": headlines, "items": picks}

    def translated(self, url, original=False, asked=False):
        """The article in the language read in, when it is written in another. With no translation
        chosen it comes as written, and in the webmail's language once `asked`."""
        said = self.read(url)
        if not said: return None
        with self.lock: a = next((a for a in self.articles if a["url"] == url), None)
        source, to, translator = (a or {}).get("lang"), self.language(), self.shared.translator
        if not to:
            to = self.s["ui"] if self.s["ui"] in translation.LANGUAGES else "en"
            original = original or not asked
        if not translator.can(source, to): return said
        if original: return {**said, "from": source, "original": True}
        # A block is translated whole, so that its sentences hold: inside it, links and bold are
        # lost (the original has them). A block that is one link keeps it. Code stays as it is.
        picked, size = [], 0
        for i, b in enumerate(said["blocks"]):
            if b["type"] in ("img", "pre") or size >= MAX_TRANSLATED: continue
            text = "".join(r["t"] for r in b["runs"])
            size += len(text)
            picked.append((i, text))
        try: title, *texts = translator.now([said["title"], *(t for _, t in picked)], source, to)
        except Exception as e:
            print("not translated", type(e).__name__, str(e)[:200], flush=True)
            return said
        blocks = list(said["blocks"])
        for (i, _), text in zip(picked, texts):
            runs = blocks[i]["runs"]
            blocks[i] = {**blocks[i], "runs": [{**runs[0], "t": text} if len(runs) == 1 else {"t": text}]}
        return {**said, "title": title, "blocks": blocks, "from": source, "original": False}

    def text(self, url, entry, title, own_lines=None):
        """An article's blocks, from its page or from what its feed gave, the longer of the two.
        `entry`: its number in Miniflux, None for a source without a feed."""
        found = []
        strip = lambda blocks: article.clean(article.tidy(blocks, title), own_lines)
        if entry:
            # What the feed itself gave comes first and is one quick call: when it is a whole article, the
            # page is not fetched (that is what made opening slow). A video's page has no text to read.
            own = []
            try: own = strip(article.blocks(self.miniflux("GET", f"/v1/entries/{entry}")["content"], url))
            except Exception: pass
            if article.length(own) >= WHOLE or video_of(url): return own
            # Miniflux may reach private addresses (for RSS-Bridge): only a public page is asked for.
            if sources.public(url):
                try: found = strip(declared_blocks(url))          # what the site says is the article
                except Exception as e: print("not read", type(e).__name__, flush=True)
            if article.length(found) < 200 and sources.public(url):
                try: found = strip(article.blocks(self.miniflux("GET", f"/v1/entries/{entry}/fetch-content?update_content=false")["content"], url))
                except Exception as e: print("not scraped", type(e).__name__, flush=True)
            if article.length(own) > article.length(found): found = own
        else:                                    # a source without a feed: Miniflux has no such article
            try: found = strip(page_blocks(url))
            except Exception as e: print("not read", type(e).__name__, flush=True)
        return found

    def readable(self, articles):
        """For each of (address, Miniflux number, title): whether it can be read whole here. Kept."""
        def one(a):
            url, entry, title = a
            if self.shared.knows(url): return None
            blocks = self.text(url, entry, title)
            self.shared.seen(url, blocks)
            return blocks
        with ThreadPoolExecutor(3) as pool: read = list(pool.map(one, articles))
        # only then judged: what the articles have in common is not their text
        for (url, _, _), blocks in zip(articles, read):
            if blocks is not None: self.shared.keep_whole(url, article.length(self.shared.unframe(url, blocks)) >= WHOLE)
        return [self.shared.whole.data["whole"].get(url, False) for url, _, _ in articles]

    def newest(self, feed):
        entries = self.miniflux("GET", f"/v1/feeds/{feed}/entries?limit={SAMPLE}&order=published_at&direction=desc")["entries"]
        return [(e["url"], e["id"], e["title"]) for e in entries]

    def read(self, url):
        """One article of one's news, whole: from its page (Miniflux's scraper), else what the
        feed gave. None for an address that is not in the news."""
        with self.lock: a = next((a for a in self.articles if a["url"] == url), None)
        if not a: return None
        if url in self.opened: return self.opened[url]
        found = self.text(url, a["id"], a["title"], self.s["drop"].get(str(a.get("feed_id"))))
        self.shared.seen(url, found)
        own = self.shared.unframe(url, found)
        if article.length(own) >= 200: found = own          # not when next to nothing would be left
        if not found and a["lead"]: found = [{"type": "p", "runs": [{"t": a["lead"]}]}]
        whole = article.length(found) >= WHOLE
        film = video_of(url)
        if film:                                   # a video: its picture, and a way to play it
            found = [{"type": "img", "src": f"https://i.ytimg.com/vi/{film}/hqdefault.jpg"}, *[b for b in found if b["type"] != "img"]]
            whole = True
        found = [{"type": "img", "id": pictures.later(b["src"])} if b["type"] == "img" else b for b in found]
        said = {"title": a["title"], "url": url, "source": a["feed"], "lang": a.get("lang"), "site": site_of(url), "at": int(a["at"]), "theme": a["theme"],
                "blocks": found, "whole": whole}
        if film: said["video"] = film
        if not film and a.get("id") and self.sound_of(a["id"]): said["audio"] = a["id"]       # an episode: Feed plays it
        if whole or found:          # a page that failed (nothing read) is asked for again next time
            self.opened[url] = said
            while len(self.opened) > 100: self.opened.pop(next(iter(self.opened)), None)
        return said

    def sound_of(self, eid):
        """The sound an entry carries (a podcast's episode), by its address; None for an entry without."""
        try: e = self.miniflux("GET", f"/v1/entries/{int(eid)}")
        except Exception: return None
        for x in e.get("enclosures") or []:
            if str(x.get("mime_type", "")).startswith("audio/") or re.search(r"\.(mp3|m4a|aac|ogg|opus|wav)(\?|$)", x.get("url", ""), re.I):
                if sources.public(x["url"]): return x["url"]
        return None

    def sources_view(self):
        """For each theme: what is followed, then what is suggested."""
        with self.lock: articles = list(self.articles)
        count, written = defaultdict(int), defaultdict(Counter)
        for a in articles:
            count[a["feed"]] += 1
            if a.get("lang"): written[a["feed"]][a["lang"]] += 1
        feeds = self.feeds()
        names = list(self.themes())
        followed = [{"theme": f["category"]["title"], "feed": f["id"], "name": f["title"], "site": f["site_url"],
                     "count": count[f["title"]], "bridge": bridge.ours(f["feed_url"]), "error": bool(f["parsing_error_count"])}
                    for f in feeds if not f["feed_url"].startswith(SEARCH)]
        followed += [{"theme": x["theme"], "page": x["url"], "name": x["name"], "site": x["url"], "count": count[x["name"]]} for x in self.s["pages"]]
        for f in followed: f["lang"] = written[f["name"]].most_common(1)[0][0] if written[f["name"]] else None
        # those judged before languages were told get theirs from the titles kept, until judged again
        offers = [{**p, "lang": p.get("lang") or language_of(p["titles"])} for p in self.suggestions(feeds)]
        searched = {f["feed_url"] for f in feeds if f["feed_url"].startswith(SEARCH)}
        added = [n for n in self.s["tags"] if n in names]
        groups = []
        # every category is listed, the person's own first, with or without a source
        for name in [*reversed(added), *(n for n in names if n not in added), ""]:
            mine = [{k: v for k, v in f.items() if k != "theme"} for f in followed if (f["theme"] if f["theme"] in names else "") == name]
            proposed = [{"feed": p["feed"], "host": p["host"], "lang": p["lang"], "share": round(100 * p["share"]), "by": p["by"], "blog": p.get("blog", False), "titles": p["titles"]}
                        for p in shared_out([p for p in offers if p["theme"] == name], 8)]
            if name or mine or proposed:
                groups.append({"theme": name, "followed": sorted(mine, key=lambda f: f["name"].lower()), "offers": proposed,
                               "search": bool(name) and search_feed(name) in searched})
        return {"busy": self.pending > 0, "themes": names, "groups": groups}


def language_of(texts):
    """The language most of these texts are in, or None."""
    found = Counter(x for x in map(translation.detect, texts) if x)
    return found.most_common(1)[0][0] if found else None


def mixed(offers, most):
    """The best offers of each language in turn: one language does not take all the places."""
    queues = defaultdict(list)
    for p in offers: queues[p.get("lang")].append(p)       # in the order of their rank
    out, turn = [], 0
    while any(turn < len(q) for q in queues.values()):
        out += [q[turn] for q in queues.values() if turn < len(q)]
        turn += 1
    return out[:most]


def framing(block):
    """Whether a block may be a site's own line: pictures, code and headings stay."""
    return block["type"] in ("p", "li", "quote", "caption")


def line_key(block):
    return hashlib.sha1(" ".join(article.words(block).split()).lower().encode()).hexdigest()[:12]


def excerpts(whole):
    """Whether most of these articles (True: read whole) are only excerpts."""
    return bool(whole) and sum(whole) < len(whole) / 2


def page_blocks(url):
    page, final = sources.text_of(url)
    return article.blocks(article.declared(page) or page, final, whole_page=True)


def is_video_feed(feed):
    return feed.startswith(("https://www.youtube.com/feeds/videos.xml", "https://youtube.com/feeds/videos.xml"))


def video_of(url):
    """The YouTube video an address points to, or None."""
    p = urllib.parse.urlparse(url)
    host = (p.hostname or "").removeprefix("www.").removeprefix("m.")
    if host == "youtube.com" and p.path == "/watch":
        v = urllib.parse.parse_qs(p.query).get("v", [""])[0]
    elif host == "youtube.com" and re.fullmatch(r"/(shorts|live|embed)/[\w-]+", p.path): v = p.path.split("/")[2]
    elif host == "youtu.be": v = p.path.strip("/")
    else: return None
    return v if re.fullmatch(r"[\w-]{6,20}", v) else None


def declared_blocks(url):
    """The article body a page declares, or nothing."""
    page, final = sources.text_of(url)
    return article.blocks(article.declared(page), final, whole_page=True)


def shared_out(offers, most):
    """Blogs and the other sites in turn, each in mixed languages."""
    kinds = [mixed([p for p in offers if p.get("blog")], most), mixed([p for p in offers if not p.get("blog")], most)]
    return [kind[i] for i in range(most) for kind in kinds if i < len(kind)][:most]


def choose(own, title, sims, names, wished, narrow, broad):
    """An article's theme and how much it counts. The feed's own theme, else one whose words the title
    holds, else the closest in meaning. A broad theme (its feeds speak of everything in tech) takes
    only what no precise one claims."""
    worded = [i for i in narrow if named(wished[names[i]]["words"], title)]
    best = max(narrow, key=lambda i: sims[i]) if narrow else int(np.argmax(sims))
    if own in names and names.index(own) not in broad: return own, max(float(sims[names.index(own)]), 0.45)
    if worded: return names[max(worded, key=lambda i: sims[i])], max(float(sims[worded].max()), 0.5)
    if sims[best] >= ON_THEME: return names[best], float(sims[best])
    if own in names: return own, max(float(sims[names.index(own)]), 0.45)
    if broad:
        top = max(broad, key=lambda i: sims[i])
        if sims[top] >= ON_THEME: return names[top], float(sims[top])
    return None, float(sims[best])
