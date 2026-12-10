"""RSS-Bridge: feeds for sites that publish none. It is only reachable inside the compose network."""
import re, urllib.error, urllib.parse, urllib.request
from collections import Counter

BASE = "http://rss-bridge"


def ours(url):
    return url.startswith(BASE + "/")


def pasted(url):
    """A feed address copied from RSS-Bridge's own page (seen through the tunnel), as Miniflux will reach it."""
    u = urllib.parse.urlsplit(url)
    if u.hostname in ("localhost", "127.0.0.1") and u.port == 8087 and "action=display" in u.query:
        return f"{BASE}/?{u.query}"
    return None


def fetch(url):
    if not ours(url): raise ValueError("not the bridge")
    with urllib.request.urlopen(url, timeout=90) as r:
        return r.read(8_000_000)


class Stay(urllib.request.HTTPRedirectHandler):
    def redirect_request(self, *a): return None


def detect(url):
    """The feed of a bridge made for this site, or None."""
    ask = f"{BASE}/?" + urllib.parse.urlencode({"action": "detect", "url": url, "format": "Atom"})
    try:
        urllib.request.build_opener(Stay).open(ask, timeout=30)
    except urllib.error.HTTPError as e:
        found = e.headers.get("Location")
        if e.code in (301, 302) and found:
            found = urllib.parse.urlsplit(urllib.parse.urljoin(BASE + "/", found))
            return f"{BASE}/?{found.query}"
    except OSError:
        pass
    return None


def css(home, selector="a", pattern="", content=""):
    """The generic bridge: links of `home` chosen by a selector and an address pattern, each article opened."""
    ask = {"action": "display", "bridge": "CssSelectorBridge", "home_page": home, "url_selector": selector, "limit": 15, "format": "Atom"}
    if pattern: ask["url_pattern"] = pattern
    if content: ask["content_selector"] = content
    return f"{BASE}/?" + urllib.parse.urlencode(ask)


def content_of(page):
    return next((tag for tag in ("article", "main") if re.search(rf"<{tag}[\s>]", page, re.I)), "body")


def pattern_of(links):
    """What the addresses of a site's articles have in common: its host, their folder, a long last name."""
    parts = [urllib.parse.urlsplit(x) for x in links]
    host = parts[0].netloc.removeprefix("www.")
    folder, n = Counter(p.path.rstrip("/").rsplit("/", 1)[0] for p in parts).most_common(1)[0]
    if n < 0.6 * len(links): folder = ""
    return rf"^https?://(www\.)?{re.escape(host)}{re.escape(folder)}/[^?#]*-[^?#]*-[^?#]*$"
