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
import sources
from store import Store

HERE = os.path.dirname(os.path.abspath(__file__))
SHOWN = 120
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
    return entries


def language_of(page):
    """The language a page declares: <html lang>, else og:locale; "" when it says none."""
    found = re.search(r"<html[^>]*\blang=[\"']?([A-Za-z]{2})", page[:4000], re.I)
    if found: return found[1].lower()
    locale = re.search(r"property=[\"']og:locale[\"'][^>]*content=[\"']([A-Za-z]{2})", page[:8000], re.I)
    return locale[1].lower() if locale else ""


def look(entry):
    """What is learnt of a site by reading its page: {lang, ok, paid, feed, at}."""
    out = {"lang": "", "ok": False, "paid": sources.known_paid(entry["url"]), "feed": "", "at": time.time()}
    try:
        page, final = sources.text_of(entry["url"])
        out["ok"] = True
        out["lang"] = language_of(page)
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

    def run(self):
        """In the background: every site looked at once (again after a month)."""
        while True:
            todo = [e for e in self.entries if time.time() - self.info.data["info"].get(e["id"], {}).get("at", 0) > STALE]
            for entry, result in zip(todo, self.pool.map(look, todo)):
                self.info.update(lambda d, e=entry, r=result: d["info"].__setitem__(e["id"], r))
            time.sleep(6 * 3600 if not todo else 60)

    def pending(self):
        return sum(1 for e in self.entries if e["id"] not in self.info.data["info"])

    def lang(self, entry):
        got = self.info.data["info"].get(entry["id"], {}).get("lang")
        return got or TLD.get(host_of(entry["url"]).rsplit(".", 1)[-1], "")

    def readable(self, entry):
        got = self.info.data["info"].get(entry["id"])
        return None if got is None else bool(got["ok"] and not got["paid"])

    def view(self, kind="site", cat="", sub="", lang="", readable=False, q="", followed=(), shows=()):
        """{categories, items, languages, checking}. `followed`: hosts followed; `shows`: addresses of followed podcasts."""
        q = q.strip().lower()[:100]
        if kind == "podcast":
            items = self.podcasts(q or cat, lang, shows)
            return {"categories": self.tree(), "items": items, "languages": [], "checking": 0}
        pool = [e for e in self.entries if (not q or q in e["name"].lower() or q in host_of(e["url"]))]
        langs = sorted({self.lang(e) for e in pool if self.lang(e)})
        items = []
        for e in pool:
            if cat and e["cat"] != cat or sub and e["sub"] != sub: continue
            if lang and self.lang(e) != lang: continue
            ok = self.readable(e)
            if readable and ok is not True: continue
            items.append({**e, "lang": self.lang(e), "readable": ok, "followed": host_of(e["url"]) in followed})
        return {"categories": self.tree(), "items": items[:SHOWN], "languages": langs, "checking": self.pending()}

    def tree(self):
        out = {}
        for e in self.entries:
            top = out.setdefault(e["cat"], {"name": e["cat"], "count": 0, "subs": {}})
            top["count"] += 1
            if e["sub"]: top["subs"][e["sub"]] = top["subs"].get(e["sub"], 0) + 1
        return [{"name": c["name"], "count": c["count"], "subs": [{"name": n, "count": k} for n, k in c["subs"].items()]} for c in out.values()]

    def podcasts(self, words, lang, shows):
        if not words: return []
        try: found = podcasts.search(words, lang)
        except Exception: return []
        return [{"id": ident(p["feed"]), "url": p["feed"], "name": p["title"], "about": p["author"], "cat": "", "sub": "", "kind": "podcast",
                 "lang": p["lang"], "readable": True, "followed": p["feed"] in shows} for p in found]
