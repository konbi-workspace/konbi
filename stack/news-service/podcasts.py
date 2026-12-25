"""Podcasts in Feed (README, "Feed"): a person's shows, their episodes, and how far each was heard.

Apart from the news: the show's feed is read here (never by the person's browser), the episode's
sound and the show's picture come through this service, so no reader's browser calls another site.
A show is found by its feed's address, or by its name in the fyyd directory (a German,
free directory without a key): only the typed words leave the server.
"""
import hashlib, html, json, os, re, threading, time, urllib.parse, urllib.request
from datetime import datetime, timezone
from email.utils import parsedate_to_datetime

from defusedxml import ElementTree as ET

import pictures
import sources
from store import Store

MAX_SHOWS, KEEP_EPISODES = 100, 200
FEED_MAX = 6_000_000
DIRECTORY = "https://api.fyyd.de/0.2/search/podcast?"
ITUNES = "{http://www.itunes.com/dtds/podcast-1.0.dtd}"
CONTENT = "{http://purl.org/rss/1.0/modules/content/}"
ATOM = "{http://www.w3.org/2005/Atom}"
AUDIO = re.compile(r"\.(mp3|m4a|aac|ogg|oga|opus|wav|flac)(\?|$)", re.I)
covers, cover_lock = {}, threading.Lock()                # show → JPEG, newest last


def ident(text): return hashlib.sha256(text.encode()).hexdigest()[:12]


def plain(text, most=600):
    text = html.unescape(re.sub(r"<[^>]+>", " ", text or ""))
    text = re.sub(r"\s+", " ", text).strip()
    return text if len(text) <= most else text[:most - 1] + "…"


def seconds(text):
    """"1:02:03", "12:30" or "3600" as seconds; 0 when unknown."""
    try:
        parts = [float(p) for p in str(text or "").strip().split(":")]
        if not parts or len(parts) > 3: return 0
        total = 0.0
        for p in parts: total = total * 60 + p
        return int(total)
    except ValueError:
        return 0


def when(text):
    try:
        moment = parsedate_to_datetime(text)
        if moment.tzinfo is None: moment = moment.replace(tzinfo=timezone.utc)
        return int(moment.timestamp())
    except (TypeError, ValueError):
        try: return int(datetime.fromisoformat(str(text).replace("Z", "+00:00")).timestamp())
        except ValueError: return 0


def text_of(node, tag):
    found = node.findtext(tag) if node is not None else None
    return (found or "").strip()


def parse(raw):
    """A podcast feed (RSS, or Atom with enclosures) as {title, author, image, link, episodes}; None if it has no sound."""
    try: root = ET.fromstring(raw)
    except Exception: return None
    channel = root.find("channel")
    box = channel if channel is not None else root
    items = box.findall("item")
    atom = not items
    if atom: items = root.findall(ATOM + "entry")
    picture = box.find(ITUNES + "image")
    image = picture.get("href") if picture is not None and picture.get("href") else text_of(box.find("image"), "url")
    show = {"title": plain(text_of(box, "title") or text_of(box, ATOM + "title"), 200), "author": plain(text_of(box, ITUNES + "author"), 120),
            "image": (image or "").strip(), "link": text_of(box, "link"), "episodes": []}
    for item in items:
        sound = None
        if atom:
            for link in item.findall(ATOM + "link"):
                if link.get("rel") == "enclosure" and link.get("href"): sound = (link.get("href"), link.get("type") or "", link.get("length") or "0")
            guid, title = text_of(item, ATOM + "id"), text_of(item, ATOM + "title")
            published, summary = text_of(item, ATOM + "published") or text_of(item, ATOM + "updated"), text_of(item, ATOM + "summary")
        else:
            enclosure = item.find("enclosure")
            if enclosure is not None and enclosure.get("url"): sound = (enclosure.get("url"), enclosure.get("type") or "", enclosure.get("length") or "0")
            guid, title, published = text_of(item, "guid"), text_of(item, "title"), text_of(item, "pubDate")
            summary = text_of(item, CONTENT + "encoded") or text_of(item, "description") or text_of(item, ITUNES + "summary")
        if not sound or not (sound[1].lower().startswith("audio/") or AUDIO.search(sound[0])): continue
        if not sources.public(sound[0]): continue
        show["episodes"].append({"id": ident(guid or sound[0]), "title": plain(title, 300) or sound[0].rsplit("/", 1)[-1][:100], "at": when(published),
                                 "url": sound[0], "size": int(sound[2]) if str(sound[2]).isdigit() else 0, "type": sound[1].split(";")[0] or "audio/mpeg",
                                 "duration": seconds(text_of(item, ITUNES + "duration")), "summary": plain(summary)})
    if not show["episodes"] or not show["title"]: return None
    show["episodes"].sort(key=lambda e: -e["at"])
    show["episodes"] = show["episodes"][:KEEP_EPISODES]
    return show


def search(term, lang=""):
    """Shows found by name: [{title, author, feed, image, lang}]."""
    term = term.strip()[:100]
    if len(term) < 2: return []
    query = {"title": term, "count": 12}
    if re.fullmatch(r"[a-z]{2}", lang or ""): query["language"] = lang
    raw, _ = sources.fetch(DIRECTORY + urllib.parse.urlencode(query), 400_000)
    out = []
    for p in (json.loads(raw).get("data") or []):
        feed = p.get("xmlURL") or ""
        if feed and sources.public(feed): out.append({"title": plain(p.get("title"), 200), "author": plain(p.get("author"), 120), "feed": feed, "image": p.get("imgURL") or "", "lang": (p.get("language") or "")[:2]})
    return out[:12]


class Podcasts:
    """A person's shows: Miniflux feeds in the category Reader keeps them in (reader.PODCASTS). Miniflux
    fetches them and keeps the episodes and which are read; how far one was heard is kept here."""

    def __init__(self, reader, folder):
        os.makedirs(folder, exist_ok=True)
        self.r = reader
        self.store = Store(os.path.join(folder, f"{reader.person}.json"), (("pos", {}),))

    def mine(self, feeds=None):
        return [f for f in (self.r.miniflux("GET", "/v1/feeds") if feeds is None else feeds) if (f.get("category") or {}).get("title") == reader_podcasts()]

    def add(self, address):
        """Follow a show by its feed's address, or a page that declares one. Returns {result, id?}."""
        address = address.strip()
        if not re.match(r"https?://", address, re.I): return {"result": "bad"}
        if not sources.public(address): return {"result": "private"}
        everything = self.r.miniflux("GET", "/v1/feeds")
        have = self.mine(everything)
        if len(have) >= MAX_SHOWS: return {"result": "full"}
        try:
            raw, final = sources.fetch(address, FEED_MAX)
            show = parse(raw)
            if show is None:
                feed, _ = sources.find_feed(address)
                if feed:
                    raw, final = sources.fetch(feed, FEED_MAX)
                    show = parse(raw)
        except Exception:
            return {"result": "unreadable"}
        if show is None: return {"result": "nosound"}
        known = next((f for f in have if f["feed_url"] == final), None)
        if known: return {"result": "known", "id": known["id"]}
        # Miniflux holds a feed once per person: one followed in Feed is moved here.
        elsewhere = next((f for f in everything if f["feed_url"] in (final, address)), None)
        if elsewhere:
            try: self.r.miniflux("PUT", f"/v1/feeds/{int(elsewhere['id'])}", {"category_id": self.r.category(reader_podcasts())})
            except Exception: return {"result": "unreadable"}
            return {"result": "moved", "id": elsewhere["id"]}
        try: made = self.r.miniflux("POST", "/v1/feeds", {"feed_url": final, "category_id": self.r.category(reader_podcasts()), "crawler": False})
        except Exception: return {"result": "unreadable"}
        return {"result": "added", "id": made["feed_id"]}

    def remove(self, fid):
        if not any(str(f["id"]) == str(fid) for f in self.mine()): return False
        self.r.miniflux("DELETE", f"/v1/feeds/{int(fid)}")
        return True

    def episode(self, e):
        sound = next((x for x in e.get("enclosures") or [] if str(x.get("mime_type", "")).startswith("audio/") or AUDIO.search(x.get("url", ""))), None)
        if not sound: return None
        return {"id": e["id"], "title": plain(e["title"], 300), "at": when(e.get("published_at")), "size": int(sound.get("size") or 0),
                "summary": plain(e.get("content")), "done": e.get("status") == "read", "pos": int(self.store.data["pos"].get(str(e["id"]), 0))}

    def shows(self):
        feeds = self.mine()
        counts = (self.r.miniflux("GET", "/v1/feeds/counters") or {}).get("unreads") or {}
        shows = [{"id": f["id"], "title": f["title"], "unplayed": int(counts.get(str(f["id"]), 0)), "site": f.get("site_url", "")} for f in feeds]
        latest = []
        if feeds:
            ids = {f["id"]: f["title"] for f in feeds}
            for e in self.r.miniflux("GET", f"/v1/entries?limit=40&status=unread&order=published_at&direction=desc&category_id={feeds[0]['category']['id']}")["entries"]:
                one = self.episode(e)
                if one: latest.append({**one, "show": e["feed_id"], "showTitle": ids.get(e["feed_id"], "")})
        return {"shows": shows, "latest": latest, "started": self.started({f["id"]: f["title"] for f in feeds})}

    def started(self, titles):
        """Every episode under way, however old, the last listened first."""
        out = []
        for eid in reversed(list(self.store.data["pos"])):
            if len(out) >= 30: break
            if not self.store.data["pos"].get(eid): continue
            try: e = self.r.miniflux("GET", f"/v1/entries/{int(eid)}")
            except Exception: continue
            if e.get("feed_id") not in titles or e.get("status") == "removed": continue
            one = self.episode(e)
            if one: out.append({**one, "show": e["feed_id"], "showTitle": titles[e["feed_id"]]})
        return out

    def show(self, fid):
        found = next((f for f in self.mine() if str(f["id"]) == str(fid)), None)
        if not found: return None
        entries = self.r.miniflux("GET", f"/v1/feeds/{int(fid)}/entries?limit=100&order=published_at&direction=desc")["entries"]
        return {"id": found["id"], "title": found["title"], "link": found.get("site_url", ""),
                "episodes": [x for x in (self.episode(e) for e in entries) if x]}

    def entry(self, eid):
        """The entry, if it is one of this person's podcasts' (their Miniflux account holds only their own)."""
        try: e = self.r.miniflux("GET", f"/v1/entries/{int(eid)}")
        except Exception: return None
        return e if (e.get("feed", {}).get("category") or {}).get("title") == reader_podcasts() else None

    def sound_url(self, eid):
        e = self.entry(eid)
        for x in (e or {}).get("enclosures") or []:
            if str(x.get("mime_type", "")).startswith("audio/") or AUDIO.search(x.get("url", "")): return x["url"]
        return None

    def progress(self, eid, position, done):
        if not self.entry(eid): return False
        def keep(d):                                   # taken out first: the last listened goes last
            d["pos"].pop(str(int(eid)), None)
            if not done and int(position) > 0: d["pos"][str(int(eid))] = int(position)
        self.store.update(keep)
        self.r.miniflux("PUT", "/v1/entries", {"entry_ids": [int(eid)], "status": "read" if done else "unread"})
        return True

    def cover(self, fid):
        with cover_lock:
            if fid in covers: return covers[fid]
        found = next((f for f in self.mine() if str(f["id"]) == str(fid)), None)
        image = None
        if found:
            try:
                show = parse(sources.fetch(found["feed_url"], FEED_MAX)[0])
                if show and show["image"]: image = pictures.shrink(urllib.parse.urljoin(found["feed_url"], show["image"]), 240, 20, 20)
            except Exception: image = None
        with cover_lock:
            covers[fid] = image
            while len(covers) > 300: covers.pop(next(iter(covers)))
        return image


def reader_podcasts():
    import reader
    return reader.PODCASTS


def open_sound(url, byte_range):
    """The episode's sound from its own server, from `byte_range` ("bytes=0-99") if it can."""
    if not sources.public(url): raise ValueError("not public")
    headers = {"User-Agent": sources.AGENT}
    if byte_range: headers["Range"] = byte_range
    return sources.web.open(urllib.request.Request(url, headers=headers), timeout=20)
