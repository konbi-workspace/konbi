"""Explore in Feed (README, "Feed"): a directory of sites and podcasts to follow, by theme, language,
kind and whether they can be read here. Yahoo-2000 style: categories and sub-categories.

The sites are those of directory.txt (the directory everyone starts with), catalog.txt and feeds.txt
(what News suggests). What the server learns about each site (its language, its feed, whether it
sells its articles) is looked up once in the background and kept for everyone. The podcasts are
looked up by name in the fyyd directory: only the typed words leave the server.
"""
import hashlib, json, os, re, threading, time, urllib.parse
from concurrent.futures import ThreadPoolExecutor

import podcasts
import pictures, sources
from store import Store

HERE = os.path.dirname(os.path.abspath(__file__))
SHOWN = 300
STALE = 30 * 86400
TLD = {"fr": "fr", "de": "de", "es": "es", "it": "it", "nl": "nl", "pt": "pt", "jp": "ja"}


def host_of(url):
    try: h = (urllib.parse.urlsplit(url).hostname or "").lower()
    except ValueError: return ""
    return h[4:] if h.startswith("www.") else h


def ident(url): return hashlib.sha256(host_of(url).encode()).hexdigest()[:10]


def load(folder=HERE):
    """The sites: directory.txt ("# Category", "## Sub-category", "address | name"), then the lists News suggests from
    ("address [theme]"). One entry per site."""
    entries, seen, top, sub = [], set(), "", ""
    def add(url, name, cat, sub_):
        if not url.startswith("http"): url = "https://" + url
        key = ident(url)
        if key in seen or not host_of(url): return
        seen.add(key)
        entries.append({"id": key, "url": url, "name": name or host_of(url), "cat": cat, "sub": sub_, "kind": "site"})
    try:
        with open(os.path.join(folder, "directory.txt"), encoding="utf-8") as f: lines = f.read().splitlines()
    except OSError: lines = []
    for line in lines:
        line = line.strip()
        if line.startswith("## "): sub = line[3:]
        elif line.startswith("# ") and not line.startswith(("# The ", "# A ")): top, sub = line[2:], ""
        elif "|" in line and top and not line.startswith("#"):
            url, name = (x.strip() for x in line.split("|", 1))
            add(url, name, top, sub)
    for listing in ("catalog.txt", "feeds.txt"):
        try:
            with open(os.path.join(folder, listing), encoding="utf-8") as f: rows = f.read().splitlines()
        except OSError: continue
        for row in rows:
            row = row.strip()
            if row and not row.startswith("#"):
                url, _, theme = row.partition(" ")
                add(url, "", theme.strip() or "Autres", "")
    # The podcasts of the directory: "feed | title | author | about | language" under "# Category" and "## Sub-category".
    try:
        with open(os.path.join(folder, "podcasts-directory.txt"), encoding="utf-8") as f: lines = f.read().splitlines()
    except OSError: lines = []
    top = sub = ""
    for line in lines:
        line = line.strip()
        if line.startswith("## "): sub = line[3:]
        elif line.startswith("# "): top, sub = line[2:], ""
        elif line.count("|") >= 4 and top and line.startswith("http"):
            url, name, author, about, lang, image = ([x.strip() for x in line.split("|", 5)] + [""])[:6]
            key = hashlib.sha256(url.encode()).hexdigest()[:10]
            if key in seen: continue
            seen.add(key)
            entries.append({"id": key, "url": url, "name": name, "cat": top, "sub": sub, "kind": "podcast", "author": author, "about": about, "lang": lang, "image": image})
    return entries


def language_of(page):
    """The language a page declares: <html lang>, else og:locale; "" when it says none."""
    found = re.search(r"<html[^>]*\blang=[\"']?([A-Za-z]{2})", page[:4000], re.I)
    if found: return found[1].lower()
    locale = re.search(r"property=[\"']og:locale[\"'][^>]*content=[\"']([A-Za-z]{2})", page[:8000], re.I)
    return locale[1].lower() if locale else ""


def look(entry):
    """What is learnt of a site by reading its page: {lang, ok, paid, feed, at}."""
    out = {"lang": "", "ok": False, "paid": sources.known_paid(entry["url"]), "feed": "", "about": "", "at": time.time()}
    try:
        page, final = sources.text_of(entry["url"])
        out["ok"] = True
        out["lang"] = language_of(page)
        meta = sources.parse(page).meta
        out["about"] = " ".join((meta.get("og:description") or meta.get("description") or "").split())[:180]
        declared = sources.parse(page).feeds
        out["feed"] = urllib.parse.urljoin(final, declared[0]) if declared else ""
        if not out["paid"]: out["paid"] = bool(sources.paywalled(page)) if re.search(r"isAccessibleForFree", page) else False
    except Exception:
        pass
    return out


class Explorer:
    def __init__(self, folder):
        self.entries = load()
        self.info = Store(os.path.join(folder, "explore.json"), (("info", {}),))
        self.pool = ThreadPoolExecutor(4)
        self.covers = os.path.join(folder, "covers")
        self.pictured = {e["id"]: e["image"] for e in self.entries if e.get("image")}

    def cover(self, key):
        """A directory show's picture, kept small; None when there is none (yet)."""
        if key not in self.pictured: return None
        try:
            with open(os.path.join(self.covers, key + ".jpg"), "rb") as f: return f.read() or None
        except OSError: return None

    def fetch_covers(self):
        """In the background, at start: the pictures not kept yet, so that the directory shows them at once."""
        os.makedirs(self.covers, exist_ok=True)
        def one(item):
            path = os.path.join(self.covers, item[0] + ".jpg")
            if os.path.exists(path): return
            image = pictures.shrink(item[1], 200, 20, 20)
            if image:
                with open(path + ".part", "wb") as f: f.write(image)
                os.replace(path + ".part", path)
        list(ThreadPoolExecutor(4).map(one, self.pictured.items()))

    def run(self):
        """In the background: every site looked at once (again after a month)."""
        while True:
            todo = [e for e in self.entries if e["kind"] == "site" and (time.time() - self.info.data["info"].get(e["id"], {}).get("at", 0) > STALE
                                                                         or "about" not in self.info.data["info"][e["id"]])]
            for entry, result in zip(todo, self.pool.map(look, todo)):
                self.info.update(lambda d, e=entry, r=result: d["info"].__setitem__(e["id"], r))
            time.sleep(6 * 3600 if not todo else 60)

    def pending(self):
        return sum(1 for e in self.entries if e["kind"] == "site" and e["id"] not in self.info.data["info"])

    def lang(self, entry):
        got = self.info.data["info"].get(entry["id"], {}).get("lang")
        return got or TLD.get(host_of(entry["url"]).rsplit(".", 1)[-1], "")

    def readable(self, entry):
        got = self.info.data["info"].get(entry["id"])
        return None if got is None else bool(got["ok"] and not got["paid"])

    def view(self, kind="site", cat="", sub="", lang="", readable=False, q="", followed=(), shows=()):
        """{categories, items, languages, checking, more}. The front page (no category, no words) has the
        categories only. `followed`: hosts followed; `shows`: addresses of followed podcasts."""
        q = q.strip().lower()[:100]
        pod = kind == "podcast"
        pool = [e for e in self.entries if e["kind"] == kind]
        langs = sorted({(e.get("lang") if pod else self.lang(e)) for e in pool if (e.get("lang") if pod else self.lang(e))})
        items = []
        if cat or q:
            for e in pool:
                if q and not (q in e["name"].lower() or q in host_of(e["url"]) or q in (e.get("author") or "").lower() or q in (e.get("about") or "").lower()): continue
                if cat and e["cat"] != cat or sub and e["sub"] != sub: continue
                code = e.get("lang") if pod else self.lang(e)
                if lang and code != lang: continue
                ok = True if pod else self.readable(e)
                if readable and ok is not True: continue
                about = e.get("about", "") if pod else self.info.data["info"].get(e["id"], {}).get("about", "")
                items.append({**{k: v for k, v in e.items() if k != "image"}, "pic": bool(e.get("image")), "lang": code, "readable": ok, "about": about, "followed": (e["url"] in shows) if pod else host_of(e["url"]) in followed})
        more = []
        if pod and q:        # what the fyyd directory knows beyond ours: only the typed words leave
            known = {i["url"] for i in items}
            more = [m for m in self.podcasts(q, lang, shows) if m["url"] not in known]
        return {"categories": self.tree(kind), "items": items[:SHOWN], "more": more, "languages": langs, "checking": 0 if pod else self.pending(), "total": len(pool)}

    def tree(self, kind="site"):
        out = {}
        for e in self.entries:
            if e["kind"] != kind: continue
            top = out.setdefault(e["cat"], {"name": e["cat"], "count": 0, "subs": {}})
            top["count"] += 1
            if e["sub"]: top["subs"][e["sub"]] = top["subs"].get(e["sub"], 0) + 1
        return [{"name": c["name"], "count": c["count"], "subs": [{"name": n, "count": k} for n, k in c["subs"].items()]} for c in out.values()]

    def podcasts(self, words, lang, shows):
        if not words: return []
        try: found = podcasts.search(words, lang)
        except Exception: return []
        return [{"id": hashlib.sha256(p["feed"].encode()).hexdigest()[:10], "url": p["feed"], "name": p["title"], "about": p["author"], "cat": "", "sub": "", "kind": "podcast",
                 "lang": p["lang"], "readable": True, "followed": p["feed"] in shows} for p in found]
