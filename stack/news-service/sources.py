"""Looking at a site: safe fetching, its feed or else its articles, and whether it asks to pay."""
import hashlib, html, ipaddress, json, re, socket, time, urllib.parse, urllib.request
from concurrent.futures import ThreadPoolExecutor
from datetime import datetime, timezone
from html.parser import HTMLParser

AGENT = "konbi-news/1.0"
PAID = 0.5               # a source with this share of paid articles or more is refused; below, paid ones are hidden
# Known to sell their articles and to turn this reader away, so that it cannot be seen on their pages.
KNOWN_PAID = "lemonde.fr leparisien.fr lefigaro.fr liberation.fr lesechos.fr mediapart.fr leprogres.fr ft.com nytimes.com wsj.com".split()
GUESSES = ("/feed", "/rss", "/feed.xml", "/rss.xml", "/atom.xml", "/index.xml")


def public(url):
    """Only https/http to addresses on the Internet: a link must not reach this machine."""
    u = urllib.parse.urlsplit(url)
    if u.scheme not in ("http", "https") or not u.hostname or u.port not in (None, 80, 443): return False
    try: found = socket.getaddrinfo(u.hostname, None, type=socket.SOCK_STREAM)
    except (OSError, UnicodeError): return False
    return all(ipaddress.ip_address(a[4][0].split("%")[0]).is_global for a in found)


class Checked(urllib.request.HTTPRedirectHandler):
    def redirect_request(self, req, fp, code, msg, headers, newurl):
        if not public(newurl): return None
        return super().redirect_request(req, fp, code, msg, headers, newurl)


web = urllib.request.build_opener(Checked)


def fetch(url, most=2_000_000):
    if not public(url): raise ValueError("not public")
    with web.open(urllib.request.Request(url, headers={"User-Agent": AGENT}), timeout=8) as r:
        return r.read(most), r.geturl()


def text_of(url):
    raw, final = fetch(url)
    return raw.decode(errors="replace"), final


class Page(HTMLParser):
    """The words of a page, its links with their words, its declared feeds and its meta tags."""
    def __init__(self):
        super().__init__()
        self.words, self.links, self.feeds, self.meta, self.title = [], [], [], {}, ""
        self._link, self._skip, self._title = None, 0, False

    def handle_starttag(self, tag, attrs):
        a = dict(attrs)
        if tag in ("script", "style"): self._skip += 1
        if tag == "title": self._title = True
        if tag == "a" and a.get("href"): self._link = [a["href"], []]
        if tag == "meta" and (a.get("property") or a.get("name")): self.meta[(a.get("property") or a.get("name")).lower()] = a.get("content") or ""
        if tag == "link" and "alternate" in (a.get("rel") or "") and (a.get("type") or "") in ("application/rss+xml", "application/atom+xml") and a.get("href"):
            self.feeds.append(a["href"])

    def handle_endtag(self, tag):
        if tag in ("script", "style") and self._skip: self._skip -= 1
        if tag == "title": self._title = False
        if tag == "a" and self._link:
            self.links.append((self._link[0], " ".join(" ".join(self._link[1]).split())))
            self._link = None

    def handle_data(self, d):
        if self._title: self.title += d
        if self._skip: return
        self.words.append(d)
        if self._link: self._link[1].append(d)


def parse(page):
    p = Page()
    try: p.feed(page or "")
    except Exception: pass
    return p


# What a page says to a reader who may not read on.
WALL = re.compile(r"article (est )?réservé (à nos|aux) abonnés|la suite (de cet article )?est réservée (à nos|aux) abonnés|"
                  r"il vous reste \d+ ?% (de (cet |l.)article )?à (lire|découvrir)|pour lire la suite, abonnez-vous|abonnez-vous pour lire la suite|"
                  r"cet article fait partie de l.édition abonnés|abonnez-vous (maintenant )?pour (poursuivre|continuer) votre lecture|"
                  r"this (post|article) is for (paying |paid )?subscribers", re.I)


def paywalled(page):
    """True or False. The mark sites give search engines comes first, then what the page says."""
    marks = [m.lower() for m in re.findall(r'"isAccessibleForFree"\s*:\s*"?(true|false)', page, re.I)]
    if marks: return "false" in marks
    if re.search(r'class="[^"]*have-paywall-content', page): return True
    p = parse(page)
    if p.meta.get("article:content_tier", "").lower() == "locked": return True
    return bool(WALL.search(" ".join(" ".join(p.words).split())))


def check_article(url):
    """True, False, or None when the page could not be read."""
    try: page = text_of(url)[0]
    except Exception: return None
    # a few bytes are a robot check, not the article: it says nothing
    return None if len(page) < 5000 else paywalled(page)


def paid_share(urls):
    """(share of paid articles, how many were read) among up to ten."""
    with ThreadPoolExecutor(5) as pool:
        read = [r for r in pool.map(check_article, urls[:10]) if r is not None]
    return (sum(read) / len(read) if read else 0.0), len(read)


def known_paid(url):
    host = (urllib.parse.urlsplit(url).hostname or "").lower()
    return any(host == k or host.endswith("." + k) for k in KNOWN_PAID)


def find_feed(url):
    """The feed of the page at `url`: the address itself, the one it declares, or a usual place."""
    page, final = text_of(url)
    if re.match(r"\s*(<\?xml[^>]*>\s*)?(<!--.*?-->\s*)*<(rss|feed|rdf)", page[:2000], re.I | re.S): return final, None
    p = parse(page)
    declared = [urllib.parse.urljoin(final, f) for f in p.feeds if "comment" not in f.lower()]
    if declared: return declared[0], p
    root = urllib.parse.urlsplit(final)
    for guess in GUESSES:
        try:
            raw, at = text_of(f"{root.scheme}://{root.netloc}{guess}")
        except Exception:
            continue
        if re.search(r"<(rss|feed|rdf:rdf)[\s>]", raw[:2000], re.I): return at, p
    return None, p


def when_of(page, p):
    found = p.meta.get("article:published_time") or next(iter(re.findall(r'"datePublished"\s*:\s*"([^"]+)"', page)), "")
    try:
        d = datetime.fromisoformat(found.strip().replace("Z", "+00:00"))
        return (d if d.tzinfo else d.replace(tzinfo=timezone.utc)).timestamp()
    except ValueError:
        return None


def article(url):
    """One article read from its page, or None when it is not one."""
    try: page, final = text_of(url)
    except Exception: return None
    p = parse(page)
    title = html.unescape(p.meta.get("og:title") or p.title).strip()
    at = when_of(page, p)
    # an article says so, or has a date of publication
    if not title or not (at or p.meta.get("og:type", "").lower() == "article"): return None
    return {"title": title[:300], "url": final, "at": at or time.time(), "text": (p.meta.get("og:description") or "")[:500], "paid": paywalled(page),
            "links": [urllib.parse.urljoin(final, h) for h, _ in p.links]}


def article_links(url):
    """The links of a page that look like articles of the same site: a long title or a long address."""
    page, final = text_of(url)
    host = urllib.parse.urlsplit(final).netloc.removeprefix("www.")
    out = []
    for href, words in parse(page).links:
        full = urllib.parse.urljoin(final, href).split("#")[0]
        u = urllib.parse.urlsplit(full)
        if u.netloc.removeprefix("www.") != host or full.rstrip("/") == final.rstrip("/") or full in out: continue
        last = u.path.rstrip("/").rsplit("/", 1)[-1]
        if len(words) >= 30 or last.count("-") >= 3: out.append(full)
    return out


def read_site(url, known, limit=20):
    """The articles of a site without a feed: {address: article}, keeping those already read."""
    links = article_links(url)[:40]
    new = [u for u in links if u not in known][:limit]
    with ThreadPoolExecutor(5) as pool:
        for link, found in zip(new, pool.map(article, new)):
            known[link] = found or {}              # {}: read, not an article
    return {u: known[u] for u in links if u in known}


def key(url):
    return "p" + hashlib.sha1(url.encode()).hexdigest()[:16]


# --- the blogs about a place ---

# What OpenStreetMap calls a country, a region or a town.
WIDE = "continent country state region province county island archipelago".split()
PLACES = [*WIDE, "city", "town", "municipality"]


def asked(url, **query):
    return json.loads(fetch(url + "?" + urllib.parse.urlencode(query))[0])


def place(word):
    """The names of a country, a region or a town of some note, in a few languages, or None when
    the word isn't one. Asked from OpenStreetMap: the word is what leaves the server."""
    for found in asked("https://nominatim.openstreetmap.org/search", q=word, format="jsonv2", limit=3, namedetails=1, **{"accept-language": "fr"}):
        names = found.get("namedetails") or {}
        # a hamlet or a shop often has the name of a thing: only places of some note count
        if found.get("addresstype") not in PLACES or found.get("importance", 0) < 0.5: continue
        if word.casefold() not in {str(x).casefold() for x in (found.get("name"), *names.values())}: continue
        # a town's other names are often common words ("Lion" for Lyon): the word alone then
        others = ("name", "name:en", "name:de", "name:es") if found["addresstype"] in WIDE else ()
        return list(dict.fromkeys([word, *(names[k] for k in others if names.get(k))]))
    return None


def blogs(names):
    """Addresses of feeds and sites that two directories give for blogs about a subject."""
    english = names[1] if len(names) > 1 else names[0]
    queries = list(dict.fromkeys([f"blog {names[0]}", f"{english} blog"]))
    found = []
    for q in queries:
        try: found.append([r.get("website") or r.get("feedId", "")[5:] for r in asked("https://cloud.feedly.com/v3/search/feeds", query=q, count=20)["results"]])
        except Exception as e: print("blogs not searched", "feedly", type(e).__name__, flush=True)
        try: found.append([r.get("URL") for r in asked("https://public-api.wordpress.com/rest/v1.1/read/feed", q=q, number=10)["feeds"]])
        except Exception as e: print("blogs not searched", "wordpress", type(e).__name__, flush=True)
    # one of each answer in turn, each address once
    turns = (a[i] for i in range(max(map(len, found), default=0)) for a in found if i < len(a))
    return list(dict.fromkeys(u for u in turns if u and u.startswith(("http://", "https://"))))
