"""NEWS prototype: reads Miniflux, sorts by meaning with a small local model, proposes new feeds.

Nothing about what is read leaves this machine: the model is in the image. Looking for new feeds
fetches public pages of sites that the articles link to.
"""
import base64, html, ipaddress, json, math, os, re, socket, threading, time, urllib.parse, urllib.request
from collections import defaultdict
from concurrent.futures import ThreadPoolExecutor
from datetime import datetime, timezone
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer

import io
import numpy as np
from PIL import Image
import bridge
import sources
from sources import fetch
from defusedxml import ElementTree as ET
from fastembed import TextEmbedding

HERE = os.path.dirname(os.path.abspath(__file__))
CATALOG = os.path.join(HERE, "catalog.txt")
MINIFLUX = os.environ.get("MINIFLUX_URL", "http://miniflux:8080")
AUTH = "Basic " + base64.b64encode(f"news:{os.environ.get('MINIFLUX_PASSWORD', '')}".encode()).decode()
STATE = "/state/state.json"
AGENT = "news-prototype/0.1"
SAME_STORY = 0.74        # cosine above which two articles tell the same story
SAME_TITLE = 0.55        # and their titles must be close too: long texts on one broad subject look alike
ON_THEME = 0.42          # cosine above which an article is about a theme
# Places that are linked everywhere and are not publications to follow.
IGNORED = ("youtube.com youtu.be twitter.com x.com facebook.com instagram.com linkedin.com reddit.com github.com gitlab.com google.com "
           "wikipedia.org wikimedia.org apple.com amazon.com amazon.fr microsoft.com t.me bsky.app tiktok.com archive.org doi.org mastodon.social "
           "gravatar.com wp.com feedburner.com paypal.com liberapay.com patreon.com awin1.com "
           "booking.com tradedoubler.com kqzyfj.com tkqlhce.com anrdoezrs.net jdoqocy.com amzn.to fnac.com cdiscount.com leboncoin.fr getyourguide.com skyscanner.fr").split()

model = TextEmbedding(os.environ["MODEL"], threads=3, local_files_only=True)
vectors, title_vectors, lock = {}, {}, threading.Lock()
data = {"articles": [], "themes": [], "proposals": [], "status": "démarrage", "timings": {}, "notice": ""}
state_lock, sorting = threading.RLock(), threading.Lock()
full_links = {}          # article id → the links of its whole text


def embed(texts):
    if not texts: return np.zeros((0, 384))
    v = np.array(list(model.embed(texts, batch_size=16)))
    return v / np.linalg.norm(v, axis=1, keepdims=True)


def state():
    try:
        with open(STATE) as f: s = json.load(f)
    except (OSError, ValueError):
        s = {}
    for name, empty in (("pages", []), ("removed", []), ("shares", {}), ("paid", {}), ("read", {}), ("proposals", {}), ("tested", {}), ("ignored", []), ("tags", []), ("untagged", [])): s.setdefault(name, empty)
    return s


def update(change):
    """One change to the state at a time."""
    with state_lock:
        s = state()
        change(s)
        with open(STATE + ".new", "w") as f: json.dump(s, f)
        os.replace(STATE + ".new", STATE)
        return s


def miniflux(method, path, body=None):
    req = urllib.request.Request(MINIFLUX + path, method=method, data=None if body is None else json.dumps(body).encode(),
                                 headers={"Authorization": AUTH, "Content-Type": "application/json"})
    with urllib.request.urlopen(req, timeout=60) as r:
        raw = r.read()
        return json.loads(raw) if raw else None


def parse(page):
    p = sources.parse(page)
    p.hrefs = [h for h, _ in p.links]
    return p


def host_of(url):
    try: h = (urllib.parse.urlsplit(url).hostname or "").lower()
    except ValueError: return ""
    return h[4:] if h.startswith("www.") else h


def themes():
    """The themes of themes.json and the tags added on the page, less those removed there."""
    with open(os.path.join(HERE, "themes.json")) as f: built = json.load(f)
    s = state()
    built.update({n: {"text": f"actualité sur {n}", "words": [n.lower()]} for n in s["tags"]})
    return {n: t for n, t in built.items() if n not in s["untagged"]}


# A tag added on the page is searched in Bing News: the one thing that leaves this server is the tag.
SEARCH = "https://www.bing.com/news/search?"


def search_feed(tag):
    return SEARCH + urllib.parse.urlencode({"q": tag, "format": "rss", "setlang": "fr", "cc": "fr"})


def unwrap(e):
    """A search result as an article of its own site, without the engine's redirect."""
    if not e["feed"].get("feed_url", "").startswith(SEARCH): return e
    u = urllib.parse.urlsplit(e["url"])
    real = urllib.parse.parse_qs(u.query).get("url", [""])[0] if u.hostname.endswith("bing.com") else e["url"]
    if not real.startswith(("http://", "https://")): real = e["url"]
    return {**e, "url": real, "search": e["feed"]["category"]["title"], "feed": {**e["feed"], "title": host_of(real)}}


def add_tag(name):
    name = " ".join(name.split())[:40]
    if not name: return ""
    for old in themes():
        if old.lower() == name.lower(): return old
    if name.lower() in ("all", "généralistes", "tout"): return ""
    category = category_of(name)
    try: miniflux("POST", "/v1/feeds", {"feed_url": search_feed(name), "category_id": category})
    except Exception as e: print("search not subscribed", type(e).__name__, flush=True)
    update(lambda s: (name in s["tags"] or s["tags"].append(name), name in s["untagged"] and s["untagged"].remove(name)))
    return name


def remove_tag(name):
    if name not in themes() or len(themes()) < 2: return False
    for f in miniflux("GET", "/v1/feeds"):
        if f["feed_url"] == search_feed(name): miniflux("DELETE", f"/v1/feeds/{f['id']}")
    update(lambda s: s["tags"].remove(name) if name in s["tags"] else s["untagged"].append(name))
    return True


def ensure_feeds():
    """The starting feeds; a dedicated one sits in a Miniflux category named after its theme."""
    have = {f["feed_url"]: f for f in miniflux("GET", "/v1/feeds")}
    removed = set(state()["removed"])
    categories = {c["title"]: c["id"] for c in miniflux("GET", "/v1/categories")}
    default = min(categories.values())
    for line in open(os.path.join(HERE, "feeds.txt")):
        url, _, theme = line.strip().partition(" ")
        if not url.startswith("http") or url in removed: continue
        if theme and theme not in categories: categories[theme] = miniflux("POST", "/v1/categories", {"title": theme})["id"]
        category = categories[theme] if theme else default
        try:
            if url not in have: miniflux("POST", "/v1/feeds", {"feed_url": url, "category_id": category, "crawler": False})
            elif have[url]["category"]["id"] != category: miniflux("PUT", f"/v1/feeds/{have[url]['id']}", {"category_id": category})
        except Exception as e: print("feed refused", url, e)


def named(words, text):
    """Whether one of the theme's words is in the text, at the start of a word."""
    return any(re.search(r"(?<!\w)" + re.escape(w), text) for w in words)


def category_of(theme):
    categories = {c["title"]: c["id"] for c in miniflux("GET", "/v1/categories")}
    if not theme: return min(categories.values())
    return categories[theme] if theme in categories else miniflux("POST", "/v1/categories", {"title": theme})["id"]


def vet():
    """Look once at each source's articles: mostly paid, it goes; partly paid, those are hidden."""
    for f in miniflux("GET", "/v1/feeds"):
        url = f["feed_url"]
        if url.startswith(SEARCH) or url in state()["shares"]: continue
        entries = miniflux("GET", f"/v1/feeds/{f['id']}/entries?limit=10&order=published_at&direction=desc")["entries"]
        if not entries: continue
        share, read = sources.paid_share([e["url"] for e in entries])
        if share >= sources.PAID or sources.known_paid(f["site_url"]) or sources.known_paid(url):
            miniflux("DELETE", f"/v1/feeds/{f['id']}")
            update(lambda s: s["removed"].append(url))
            print("paid source removed", f["title"], round(share, 2), flush=True)
        else:
            update(lambda s: s["shares"].update({url: [share, read]}))


def page_entries():
    """The articles of the sources without a feed, shaped like Miniflux's."""
    out = []
    for source in state()["pages"]:
        known = dict(state()["read"].get(source["url"], {}))
        try: found = sources.read_site(source["url"], known)
        except Exception as e:
            print("site not read", source["url"], type(e).__name__)
            found = known
        update(lambda s: s["read"].update({source["url"]: found}))
        for link, a in found.items():
            if a and not a["paid"]:
                out.append({"id": sources.key(link), "title": a["title"], "url": a["url"], "content": html.escape(a["text"]), "links": a["links"],
                            "published_at": datetime.fromtimestamp(a["at"], timezone.utc).isoformat(),
                            "feed": {"title": source["name"], "feed_url": source["url"], "category": {"title": source["theme"] or "All"}}})
    return out


def without_paid(entries):
    """Only the free articles. Every one is looked at once: a sample misses a source that sells a few."""
    s = state()
    ask = [e["url"] for e in entries if e["url"] not in s["paid"]]
    with ThreadPoolExecutor(5) as pool:
        found = {u: r for u, r in zip(ask, pool.map(sources.check_article, ask)) if r is not None}
    if found: s = update(lambda s: s["paid"].update(found))
    return [e for e in entries if not s["paid"].get(e["url"])]


def when(entry): return datetime.fromisoformat(entry["published_at"].replace("Z", "+00:00")).timestamp()


def sort_articles():
    with sorting: return sort_now()


def sort_now():
    started = time.time()
    entries = miniflux("GET", "/v1/entries?limit=1000&order=published_at&direction=desc")["entries"]
    entries = [unwrap(e) for e in entries + page_entries() if time.time() - when(e) < 14 * 86400]
    entries = [e for e in entries if not (e.get("search") and sources.known_paid(e["url"]))]
    urls = defaultdict(list)
    for e in entries: urls[e["feed"]["title"]].append(e["url"])
    data["urls"] = urls
    entries = sorted(without_paid(entries), key=when, reverse=True)
    pages = {e["id"]: parse(e.get("content")) for e in entries}
    new = [e for e in entries if e["id"] not in vectors]
    for e, v in zip(new, embed([f"{e['title']}. {' '.join(pages[e['id']].words)[:400]}" for e in new])): vectors[e["id"]] = v
    for e, v in zip(new, embed([e["title"] for e in new])): title_vectors[e["id"]] = v
    wished = themes()
    names = list(wished)
    theme_vectors = embed([t["text"] for t in wished.values()])
    out, stories = [], []
    for e in entries:
        v = vectors[e["id"]]
        sims = theme_vectors @ v
        # A broad theme (its feeds speak of everything in tech) takes only what no precise one claims.
        # A theme is the feed's own, else one whose words the title holds, else the closest in meaning.
        own, title = e["feed"]["category"]["title"], e["title"].lower()
        broad = {i for i, n in enumerate(names) if wished[n].get("broad")}
        narrow = [i for i in range(len(names)) if i not in broad]
        worded = [i for i in narrow if named(wished[names[i]]["words"], title)]
        best = max(narrow, key=lambda i: sims[i]) if narrow else int(np.argmax(sims))
        if own in names and names.index(own) not in broad: why, score = own, max(float(sims[names.index(own)]), 0.45)
        elif worded: why, score = names[max(worded, key=lambda i: sims[i])], max(float(sims[worded].max()), 0.5)
        elif sims[best] >= ON_THEME: why, score = names[best], float(sims[best])
        elif own in names: why, score = own, max(float(sims[names.index(own)]), 0.45)
        elif broad and max(sims[i] for i in broad) >= ON_THEME:
            top = max(broad, key=lambda i: sims[i]); why, score = names[top], float(sims[top])
        else: why, score = None, float(sims[best])
        theme = why
        a = {"id": e["id"], "title": e["title"], "url": e["url"], "feed": e["feed"]["title"], "at": when(e), "why": why, "theme": theme, "score": score,
             "links": e.get("links") or pages[e["id"]].hrefs, "search": e.get("search"), "img": picture_of(e)}
        # the same story: close enough to the first article of an earlier group, within three days
        for story in stories:
            if abs(story[0]["at"] - a["at"]) < 3 * 86400 and float(vectors[story[0]["id"]] @ v) >= SAME_STORY and float(title_vectors[story[0]["id"]] @ title_vectors[e["id"]]) >= SAME_TITLE:
                story.append(a); break
        else:
            stories.append([a])
        out.append(a)
    for n, story in enumerate(stories):
        for a in story: a["story"] = n
    with lock:
        data["articles"], data["themes"] = out, names
        data["timings"].update(sorted=len(out), new=len(new), sort_s=round(time.time() - started, 1))
    return out, theme_vectors


def picture_of(e):
    """The address of an article's picture, as its feed gives it."""
    for x in e.get("enclosures") or []:
        if x.get("mime_type", "").startswith("image/") and x["url"].startswith(("http://", "https://")): return x["url"]
    for tag in re.findall(r"<img[^>]*>", e.get("content") or ""):
        src = re.search(r'\ssrc="(https?://[^"]+)"', tag)
        if src and not re.search(r'pixel|gravatar|emoji|feedburner|doubleclick|\.gif|(width|height)="1"', tag, re.I): return html.unescape(src[1])
    return None


thumbs = {}                                      # address → small JPEG, or None when it cannot be had


def thumbnail(url):
    """The picture fetched by this server, so that the reader's browser calls no other site."""
    if url not in thumbs:
        small = None
        try:
            image = Image.open(io.BytesIO(fetch(url)[0]))
            if image.width >= 120 and image.height >= 80:
                image.thumbnail((360, 360))
                out = io.BytesIO(); image.convert("RGB").save(out, "JPEG", quality=78); small = out.getvalue()
        except Exception:
            pass
        while len(thumbs) > 800: thumbs.pop(next(iter(thumbs)), None)
        thumbs[url] = small
    return thumbs[url]


def page_picture(url):
    """The picture an article's own page announces, for the feeds that give none."""
    if url not in announced:
        try:
            page, final = sources.text_of(url)
            meta = sources.parse(page).meta
            found = meta.get("og:image") or meta.get("twitter:image")
            announced[url] = urllib.parse.urljoin(final, found) if found else None
        except Exception:
            announced[url] = None
        while len(announced) > 2000: announced.pop(next(iter(announced)), None)
    return announced[url]


announced, resizing = {}, threading.Semaphore(4)


def story_picture(a, others):
    """A small picture for an article: its feed's, its page's, else that of another telling of the story."""
    with resizing:
        for x in (a, *others[:2]):
            for address in (x["img"], None):
                address = address or page_picture(x["url"])
                small = thumbnail(address) if address else None
                if small: return small
    return None


picked, queued, pool = {}, set(), ThreadPoolExecutor(4)      # article id → its small picture, or None


def want_picture(a, others):
    """Fetch it behind the page; it shows from the next load on."""
    key = str(a["id"])
    if key in picked or key in queued: return
    queued.add(key)
    def run():
        try: picked[key] = story_picture(a, others)
        finally: queued.discard(key)
    pool.submit(run)


def prepare_pictures():
    for key in set(picked) - {str(a["id"]) for a in data["articles"]}: picked.pop(key, None)
    for tag in (None, *themes()): page("actu", tag)


def link_of(node):
    for c in node:
        if c.tag.rsplit("}", 1)[-1] == "link" and c.get("rel", "alternate") == "alternate":
            return (c.get("href") or c.text or "").strip()
    return ""


def feed_items(raw):
    root = ET.fromstring(raw)
    items = []
    for node in root.iter():
        if node.tag.rsplit("}", 1)[-1] not in ("item", "entry"): continue
        parts = {c.tag.rsplit("}", 1)[-1]: (c.text or "") for c in node}
        title = parts.get("title", "").strip()
        if title:
            items.append((title, " ".join(parse(parts.get("description") or parts.get("summary") or "").words)[:300],
                          parts.get("pubDate") or parts.get("updated") or parts.get("published") or "", link_of(node)))
    return items[:15]


def age_days(text):
    from email.utils import parsedate_to_datetime
    for read in (parsedate_to_datetime, lambda t: datetime.fromisoformat(t.replace("Z", "+00:00"))):
        try:
            d = read(text.strip())
            return (datetime.now(timezone.utc) - (d if d.tzinfo else d.replace(tzinfo=timezone.utc))).days
        except (ValueError, TypeError, AttributeError): pass
    return None


def catalog():
    with open(CATALOG) as f:
        return [line.split(None, 1) for line in f.read().splitlines() if line.startswith("http")]


def judge(url, theme_vectors):
    """The feed of a site if it is alive and free, with how much of it is on one's themes; else None."""
    feed, _ = sources.find_feed(url)
    if not feed: return None
    items = feed_items(fetch(feed)[0])
    ages = [x for x in (age_days(i[2]) for i in items) if x is not None]
    if len(items) < 3 or (ages and min(ages) > 60): return None
    wished = themes()
    names = list(wished)
    v = embed([f"{t}. {d}" for t, d, _, _ in items])
    sims = v @ theme_vectors.T
    # an article is on a theme when it is close to it in meaning, or its title holds one of its words
    on = np.array([[sims[k][i] >= ON_THEME or named(wished[n]["words"], items[k][0].lower()) for i, n in enumerate(names)] for k in range(len(items))])
    if sources.paid_share([i[3] for i in items if i[3]][:6])[0] >= sources.PAID: return None
    return {"feed": feed, "share": float(on.any(axis=1).mean()), "theme": names[int(np.argmax(on.sum(axis=0) + 0.01 * sims.mean(axis=0)))],
            "titles": [t for t, _, _, _ in items[:3]]}


def followed_hosts():
    feeds = miniflux("GET", "/v1/feeds")
    s = state()
    hosts = {host_of(f["site_url"]) for f in feeds} | {host_of(f["feed_url"]) for f in feeds if not bridge.ours(f["feed_url"])}
    return hosts | {host_of(x["url"]) for x in s["pages"]} | {host_of(u) for u in s["removed"]} | set(s["ignored"])


def path_key(url):
    """A site, or a section of one: actu.fr/paris and actu.fr/lyon are two sources."""
    u = urllib.parse.urlsplit(url)
    return u.netloc.removeprefix("www.") + u.path.rstrip("/")


def discover(articles, theme_vectors):
    """New suggestions: the catalog, and the sites the articles on one's themes link to."""
    started = time.time()
    known = followed_hosts()
    cited = defaultdict(dict)                     # host → {article id: feed that cites}
    about = defaultdict(lambda: defaultdict(int))  # host → {theme of the citing article: times}
    # Feeds often give a summary only: the whole text of the articles on one's themes has the links.
    by_theme = defaultdict(list)
    for a in sorted(articles, key=lambda a: -a["score"]):
        if a["theme"]: by_theme[a["theme"]].append(a)
    for a in [a for best in by_theme.values() for a in best[:30] if a["id"] not in full_links and not a["search"]]:
        if str(a["id"]).startswith("p"): continue
        try: full_links[a["id"]] = parse(miniflux("GET", f"/v1/entries/{a['id']}/fetch-content")["content"]).hrefs
        except Exception: full_links[a["id"]] = []
    for a in articles:
        if not a["why"]: continue
        own = host_of(a["url"])
        if a["search"] and own not in known: cited[own][a["id"]] = f"recherche « {a['search']} »"; about[own][a["search"]] += 1
        for link in a["links"] + full_links.get(a["id"], []):
            h = host_of(urllib.parse.urljoin(a["url"], link))
            if h and h != own and h not in known and not any(h == i or h.endswith("." + i) for i in IGNORED):
                cited[h][a["id"]] = a["feed"]; about[h][a["theme"]] += 1
    tested = state()["tested"]
    due = lambda key: time.time() - tested.get(key, 0) > 7 * 86400
    # The most cited candidates of every theme not yet looked at: the talkative themes do not take all the places.
    queues = defaultdict(list)
    for host, by in sorted(cited.items(), key=lambda c: (-len(set(c[1].values())), -len(c[1]))):
        if due(host): queues[max(about[host], key=about[host].get)].append(host)
    wanted = [(path_key(u), u, t) for u, t in catalog() if due(path_key(u)) and host_of(u) not in known]
    wanted += [(h, f"https://{h}/", None) for hosts in queues.values() for h in hosts[:10]]
    tried = 0
    for key, url, theme in wanted:
        if sources.known_paid(url): continue
        tried += 1
        try: found = judge(url, theme_vectors)
        except Exception: found = None
        # a site picked by hand need not speak of its theme in every title; a cited one must
        if found and (theme or found["share"] >= 0.3):
            by = cited.get(host_of(url), {})
            found.update(host=key, theme=theme or found["theme"], cited=len(by), by=sorted(set(by.values())),
                         rank=found["share"] + math.log(1 + len(by) + 2 * len(set(by.values()))))
            update(lambda s: s["proposals"].update({found["feed"]: found}))
        update(lambda s: s["tested"].update({key: time.time()}))
    with lock:
        data["timings"].update(candidates=len(cited), tried=tried, discover_s=round(time.time() - started, 1))


def suggestions():
    """What was found and is neither followed nor set aside, best first."""
    s = state()
    feeds = {f["feed_url"] for f in miniflux("GET", "/v1/feeds")}
    gone = set(s["ignored"])
    return sorted((p for p in s["proposals"].values() if p["feed"] not in feeds and p["feed"] not in s["removed"] and p["host"] not in gone), key=lambda p: -p["rank"])


def refresh():
    data["status"] = "vérification des sources"
    vet()
    data["status"] = "tri en cours"
    articles, themes = sort_articles()
    prepare_pictures()
    data["status"] = "recherche de nouvelles sources"
    discover(articles, themes)
    data["status"] = "à jour"
    print("refreshed", data["timings"], "proposals", len(suggestions()), flush=True)


wake = threading.Event()
pending = []                                      # one entry per re-sort still running after a click


def sort_behind():
    pending.append(1)
    def run():
        try:
            sort_articles()
            prepare_pictures()
        finally:
            pending.pop()
            wake.set()
    threading.Thread(target=run, daemon=True).start()


def loop():
    while True:
        try: ensure_feeds(); break
        except Exception as e: print("waiting for miniflux", type(e).__name__); time.sleep(3)
    while True:
        try: refresh()
        except Exception as e: print("refresh failed", type(e).__name__, e, flush=True)
        wake.wait(900)
        wake.clear()


E_ = html.escape


def follow(feed, theme, enough=1):
    """Subscribe Miniflux to a feed, unless it is mostly paid. None when it gives too little."""
    try: items = feed_items(bridge.fetch(feed) if bridge.ours(feed) else fetch(feed)[0])
    except Exception: items = []
    if bridge.ours(feed) and len(items) < enough: return None
    share, read = sources.paid_share([i[3] for i in items if i[3].startswith("http")])
    if share >= sources.PAID: return f"Refusé : {round(share * 100)} % des {read} articles lus sont réservés aux abonnés."
    try: miniflux("POST", "/v1/feeds", {"feed_url": feed, "category_id": category_of(theme)})
    except Exception: return "Flux refusé par Miniflux (déjà suivi, ou illisible)."
    update(lambda s: (s["shares"].update({feed: [share, read]}), feed in s["removed"] and s["removed"].remove(feed)))
    note = f" Ses articles payants ({round(share * 100)} %) seront masqués." if share else (" Paywall impossible à vérifier." if not read else "")
    return f"Ajouté.{note}"


def landed(url):
    """Where the address leads: RSS-Bridge does not follow every redirect."""
    try: return sources.text_of(url)[1]
    except Exception: return url


def by_selector(url, selector):
    """RSS-Bridge's generic bridge with the person's own selector."""
    feed = bridge.css(url, selector)
    try:
        links = [i[3] for i in feed_items(bridge.fetch(feed)) if i[3].startswith("http")]
        feed = bridge.css(url, selector, content=bridge.content_of(sources.text_of(links[0])[0]))
    except Exception:
        return "RSS-Bridge ne trouve rien avec ce sélecteur."
    return feed


def add_source(address, theme, selector=""):
    """Follow a site: by its feed, else through RSS-Bridge, else by reading its page ourselves."""
    url = address.strip()
    own = bridge.pasted(url)
    if own: return follow(own, theme) or "RSS-Bridge ne renvoie aucun article pour cette adresse."
    if "://" not in url: url = "https://" + url
    if len(url) > 500 or not sources.public(url): return "Adresse refusée : il faut une adresse publique en http ou https."
    if sources.known_paid(url): return f"Refusé : {host_of(url)} réserve des articles à ses abonnés."
    if selector:
        feed = by_selector(landed(url), selector)
        if not bridge.ours(feed): return feed
        return follow(feed, theme) or "RSS-Bridge ne trouve rien avec ce sélecteur."
    try: feed, _ = sources.find_feed(url)
    except Exception: feed = None
    if feed:
        said = follow(feed, theme)
        return f"{said} Par son flux : {host_of(feed)}." if said.startswith("Ajouté") else said
    special = bridge.detect(url)
    said = follow(special, theme) if special else None
    if said: return f"{said} Par un pont RSS-Bridge dédié à ce site." if said.startswith("Ajouté") else said
    url = landed(url)
    try: found = {u: a for u, a in sources.read_site(url, {}, 12).items() if a}
    except Exception: found = {}
    if len(found) < 3: return "Pas de flux, et pas assez d'articles reconnus (donnez la page des actualités, ou un sélecteur CSS)."
    share = sum(a["paid"] for a in found.values()) / len(found)
    if share >= sources.PAID: return f"Refusé : {round(share * 100)} % des articles lus sont réservés aux abonnés."
    said = follow(bridge.css(url, pattern=bridge.pattern_of(list(found)), content=bridge.content_of(sources.text_of(next(iter(found)))[0])), theme, 3)
    if said: return f"{said} Sans flux : RSS-Bridge en fabrique un à partir de la page." if said.startswith("Ajouté") else said
    if any(s["url"] == url for s in state()["pages"]): return "Déjà suivi."
    name = host_of(url)
    update(lambda s: (s["pages"].append({"url": url, "name": name, "theme": theme}), s["read"].update({url: found})))
    return f"Ajouté, lu directement sur la page ({len(found)} articles) : RSS-Bridge n'y arrive pas."


def remove_source(form):
    if form.get("page"):
        update(lambda s: (s.__setitem__("pages", [x for x in s["pages"] if x["url"] != form["page"]]), s["read"].pop(form["page"], None)))
        return "Source retirée."
    feed = next((f for f in miniflux("GET", "/v1/feeds") if str(f["id"]) == form.get("feed")), None)
    if not feed: return ""
    miniflux("DELETE", f"/v1/feeds/{feed['id']}")
    update(lambda s: s["removed"].append(feed["feed_url"]))
    return f"« {feed['title']} » retirée."


def source_link(a):
    u = urllib.parse.urlsplit(a["url"])
    if u.scheme not in ("http", "https"): return E_(a["feed"])
    return f'<a class=src href="{E_(u.scheme + "://" + u.netloc)}/" rel="noreferrer noopener" target=_blank>{E_(a["feed"])}</a>'


def row(a, extra="", picture=None, more=""):
    link = a["url"] if a["url"].startswith(("http://", "https://")) else "#"
    why = f" · parce que : {E_(a['why'])}" if a["why"] else ""
    image = f'<img src="/img?id={urllib.parse.quote(str(picture["id"]))}" alt="" loading=lazy>' if picture and picked.get(str(picture["id"])) else ""
    return (f'<li><div><a href="{E_(link)}" rel="noreferrer noopener" target=_blank>{E_(a["title"])}</a>'
            f'<small>{source_link(a)} · {datetime.fromtimestamp(a["at"]).strftime("%d/%m %Hh")}{why}{extra}</small>{more}</div>{image}</li>')


SAID = {"added": "Tag « {} » ajouté", "known": "Le tag « {} » existe déjà", "removed": "Tag « {} » retiré",
        "refused": "Ce nom ne peut pas servir de tag", "last": "Il faut garder au moins un tag"}


def page(view, theme=None, said="", about=""):
    with lock:
        articles, t = list(data["articles"]), dict(data["timings"])
    stories = defaultdict(list)
    for a in articles: stories[a["story"]].append(a)
    now = time.time()
    aside = ""
    if view in ("sources", "flux"):
        view = "sources"
        s = state()
        count = defaultdict(int)
        for a in articles: count[a["feed"]] += 1
        urls = data.get("urls", {})
        followed = [{"theme": f["category"]["title"], "name": f["title"], "site": f["site_url"], "host": host_of(f["site_url"] if bridge.ours(f["feed_url"]) else f["feed_url"]), "key": "feed", "value": f["id"],
                     "note": (" · par RSS-Bridge" if bridge.ours(f["feed_url"]) else "") + (" · en erreur" if f["parsing_error_count"] else "") + (" · articles payants masqués" if any(s["paid"].get(u) for u in urls.get(f["title"], [])) else "")}
                    for f in miniflux("GET", "/v1/feeds") if not f["feed_url"].startswith(SEARCH)]
        followed += [{"theme": x["theme"], "name": x["name"], "site": x["url"], "host": host_of(x["url"]), "key": "page", "value": x["url"], "note": " · sans flux, lu sur la page"}
                     for x in s["pages"]]
        groups = defaultdict(list)
        for f in followed: groups[f["theme"] if f["theme"] in data["themes"] else "Généralistes"].append(f)
        offers = defaultdict(list)
        for p in suggestions(): offers[p["theme"]].append(p)
        total = sum(min(len(x), 5) for x in offers.values())
        options = "".join(f"<option>{E_(t)}</option>" for t in data["themes"])
        notice = f"<li><b>{E_(data['notice'])}</b></li>" if data["notice"] else ""
        body = (f'<li><form method=post action=/source class=add><input name=url required maxlength=500 placeholder="Adresse d\'un site ou d\'un flux">'
                f'<select name=theme><option value="">Sans thème</option>{options}</select><button>Ajouter la source</button><input name=selector maxlength=200 placeholder="Facultatif, pour un site sans flux : sélecteur CSS des liens d\'articles"></form></li>{notice}<li><b>{len(followed)} sources suivies · {total} suggestions</b></li>')
        for name in [*data["themes"], "Généralistes"]:
            if name not in groups and name not in offers: continue
            body += f"<li class=group><b>{E_(name)}</b></li>"
            for f in sorted(groups.get(name, []), key=lambda f: f["name"].lower()):
                site = f["site"] if f["site"].startswith(("http://", "https://")) else "#"
                body += (f'<li><div><a href="{E_(site)}" rel="noreferrer noopener" target=_blank>{E_(f["name"])}</a>'
                         f'<small>{E_(f["host"])} · {count[f["name"]]} article(s) sur 14 jours{f["note"]}</small></div>'
                         f'<form method=post action=/remove><input type=hidden name={f["key"]} value="{E_(str(f["value"]))}"><button>Retirer</button></form></li>')
            for p in offers.get(name, [])[:5]:
                why = f'cité par {", ".join(p["by"])}' if p["by"] else "choisi à la main"
                hidden = f'<input type=hidden name=feed value="{E_(p["feed"])}">'
                body += (f'<li class=new><div><b>{E_(p["host"])}</b> <em>suggestion</em><small>{round(100 * p["share"])} % sur vos thèmes · {E_(why)}</small>'
                         f'<small>{E_(" | ".join(p["titles"]))}</small></div><span><form method=post action=/add>{hidden}<button>Ajouter</button></form>'
                         f'<form method=post action=/ignore>{hidden}<button>Ignorer</button></form></span></li>')
        body += "<li class=group><b>Tags</b></li><li class=chips>" + "".join(
            f'<form method=post action=/untag class=tag><input type=hidden name=t value="{E_(t)}">{E_(t)}<button title="Retirer ce tag">×</button></form>' for t in themes()) + "</li>"
    else:
        view = "actu"
        names = list(themes())
        if theme not in names: theme = None
        rank = lambda a: a["score"] - 0.12 * (now - a["at"]) / 86400
        mine = [s for s in stories.values() if theme is None or any(a["theme"] == theme for a in s)]
        outlets = lambda s: sorted({a["feed"] for a in s})
        def shown(s):
            first = max(s, key=rank)
            others = [a for a in s if a is not first][:3]
            more = "".join(f'<li><a href="{E_(a["url"])}" rel="noreferrer noopener" target=_blank>{E_(a["title"])}</a> <small>{source_link(a)}</small></li>' for a in others)
            extra = f" · {len(outlets(s))} sources" if len(outlets(s)) > 1 else ""
            want_picture(first, [a for a in s if a is not first])
            return row(first, extra, first, f"<ul class=more>{more}</ul>" if more else "")
        top = sorted((s for s in mine if len(outlets(s)) > 1 and now - max(a["at"] for a in s) < 2 * 86400),
                     key=lambda s: (-len(outlets(s)), -max(a["at"] for a in s)))[:5]
        queues, per_feed, picks = defaultdict(list), defaultdict(int), []
        for s in sorted(mine, key=lambda s: -max(map(rank, s))):
            first = max(s, key=rank)
            t = theme or first["theme"]
            if s not in top and t and now - first["at"] < 7 * 86400: queues[t].append(s)
        # one theme after the other, so that none drowns the others
        wanted = [t for t in names if t in queues]
        while len(picks) < 40 and any(queues[t] for t in wanted):
            for t in wanted:
                while queues[t]:
                    s = queues[t].pop(0)
                    feed = max(s, key=rank)["feed"]
                    if per_feed[feed] >= 5: continue
                    per_feed[feed] += 1
                    picks.append(shown(s))
                    break
                if len(picks) >= 40: break
        body = ("<li class=head>À la une</li>" + "".join(map(shown, top)) if top else "") + ("<li class=head>Pour toi</li>" if picks else "") + "".join(picks)
        count = defaultdict(int)
        for a in articles: count[a["theme"]] += 1
        links = "".join(f'<li><a class="{"on" if t == theme else ""}" href="/?t={urllib.parse.quote(t)}">{E_(t)} <small>{count[t]}</small></a>'
                        '</li>' for t in names)
        aside = (f'<aside><ul><li><a class="{"" if theme else "on"}" href="/">Tout</a></li>{links}</ul>'
                 '<form method=post action=/tag class=add><input name=name required maxlength=40 placeholder="Nouveau tag"><button>+</button></form></aside>')
    flash = refresh_tag = ""
    if said in SAID:
        busy = bool(pending)
        text = SAID[said].format(about or theme or "")
        flash = f'<p class="flash{" busy" if busy else ""}">{"⏳" if busy else "✓"} {E_(text)}{" · mise à jour des articles…" if busy else ""}</p>'
        if busy: refresh_tag = "<meta http-equiv=refresh content=3>"
    tabs = "".join(f'<a class="{"on" if v == view else ""}" href="/?v={v}">{n}</a>' for v, n in (("actu", "Actualités"), ("sources", "Sources")))
    return f"""<!doctype html><meta charset=utf-8>{refresh_tag}<meta name=viewport content="width=device-width"><title>NEWS (essai)</title><style>
body{{font:15px system-ui;max-width:1040px;margin:24px auto;padding:0 16px;color:#111}}nav a{{margin-right:16px;text-decoration:none;color:#555}}nav a.on{{color:#111;font-weight:600}}
ul{{list-style:none;padding:0}}li{{display:flex;justify-content:space-between;gap:12px;padding:12px 0;border-bottom:1px solid #ddd}}small{{display:block;color:#777}}a{{color:#0b4bb3;text-decoration:none}}
li.chips{{flex-wrap:wrap;justify-content:flex-start;gap:6px}}li.chips a{{border:1px solid #ddd;border-radius:99px;padding:2px 10px;font-size:13px}}li.chips a.on{{background:#0b4bb3;color:#fff;border-color:#0b4bb3}}
form.add{{display:flex;gap:6px;flex-wrap:wrap;width:100%}}form.add input{{flex:1;min-width:220px;padding:6px 8px}}
li.new{{background:#f5f8ff;padding-left:8px;padding-right:8px}}em{{font-size:12px;color:#0b4bb3}}
.cols{{display:flex;gap:24px;align-items:flex-start;flex-wrap:wrap}}.cols>ul{{flex:1;min-width:300px;margin-top:8px}}
aside{{width:220px}}aside ul{{margin:8px 0}}aside li{{padding:0;border:0;align-items:center;gap:4px}}aside li a{{flex:1;padding:4px 10px;border-radius:8px;color:#333}}aside li a.on{{background:#0b4bb3;color:#fff}}
aside small{{display:inline;color:inherit;opacity:.6}}aside button{{border:0;background:none;color:#aaa}}aside form.add input{{min-width:0}}
li.head{{font-weight:600;border-bottom:2px solid #ddd;margin-top:10px}}ul.more small{{display:inline}}ul.more small::before{{content:"· "}}
.flash{{background:#e8f6ea;color:#1b6b30;border-radius:8px;padding:6px 12px}}.flash.busy{{background:#fff4dc;color:#7a5500}}
button:active{{transform:scale(.85);background:#0b4bb3;color:#fff}}
img{{width:120px;height:80px;object-fit:cover;border-radius:8px;flex:none}}li>div{{flex:1;min-width:0}}
small a.src{{color:#555;text-decoration:underline dotted}}
form.tag{{border:1px solid #ddd;border-radius:99px;padding:2px 4px 2px 10px;font-size:13px;display:flex;gap:4px;align-items:center}}form.tag button{{border:0;background:none;color:#999}}
li.group{{margin-top:14px;border-bottom:2px solid #ddd}}
ul.more{{margin:6px 0 0 2px;padding-left:12px;border-left:3px solid #d5deee;font-size:13px}}ul.more li{{display:block;padding:2px 0;border:0}}span{{display:flex;gap:4px}}button{{cursor:pointer}}</style>
<h2>NEWS — essai</h2><nav>{tabs}</nav><small>{E_(data["status"])} · {E_(json.dumps(t))}</small>{flash}<div class=cols>{aside}<ul>{body or "<li>Rien pour l'instant.</li>"}</ul></div>"""


class Page(BaseHTTPRequestHandler):
    def log_message(self, *a): pass

    def ours(self):
        """Asked for by name of this machine, and from this page: no other site can post here."""
        hosts = ("127.0.0.1:8085", "localhost:8085", os.environ.get("PUBLIC_HOST", ""))
        origin = self.headers.get("Origin")
        return self.headers.get("Host") in hosts and (not origin or urllib.parse.urlsplit(origin).netloc in hosts)

    def reply(self, code, text="", location=None):
        raw = text.encode()
        self.send_response(code)
        if location: self.send_header("Location", location)
        self.send_header("Content-Type", "text/html; charset=utf-8"); self.send_header("Content-Length", str(len(raw)))
        self.send_header("Content-Security-Policy", "default-src 'none'; img-src 'self'; style-src 'unsafe-inline'; form-action 'self'; frame-ancestors 'none'")
        self.end_headers(); self.wfile.write(raw)

    def do_GET(self):
        if not self.ours(): return self.reply(403)
        u = urllib.parse.urlsplit(self.path)
        q = urllib.parse.parse_qs(u.query)
        if u.path == "/img":
            with lock: a = next((a for a in data["articles"] if str(a["id"]) == q.get("id", [""])[0]), None)   # only a listed article's
            small = picked.get(str(a["id"])) if a else None
            if not small: return self.reply(404)
            self.send_response(200)
            for k, v in (("Content-Type", "image/jpeg"), ("Content-Length", str(len(small))), ("Cache-Control", "private, max-age=86400"), ("X-Content-Type-Options", "nosniff")): self.send_header(k, v)
            self.end_headers(); return self.wfile.write(small)
        self.reply(200, page(q.get("v", ["actu"])[0], q.get("t", [None])[0], q.get("m", [""])[0], q.get("n", [""])[0][:40]))

    def do_POST(self):
        if not self.ours(): return self.reply(403)
        form = dict(urllib.parse.parse_qsl(self.rfile.read(min(int(self.headers.get("Content-Length") or 0), 4096)).decode()))
        if self.path in ("/tag", "/untag"):
            if self.path == "/tag":
                before = set(themes())
                name = add_tag(form.get("name", ""))
                said = {"t": name, "m": "known" if name in before else "added"} if name else {"m": "refused"}
            else:
                name = form.get("t", "")
                said = {"v": "sources", "m": "removed", "n": name} if remove_tag(name) else {"v": "sources", "m": "last"}
            sort_behind()
            return self.reply(303, location="/?" + urllib.parse.urlencode(said))
        if self.path == "/ignore":
            p = state()["proposals"].get(form.get("feed"))
            if p: update(lambda s: s["ignored"].append(p["host"]))
            return self.reply(303, location="/?v=sources")
        if self.path in ("/add", "/source", "/remove"):
            try:
                if self.path == "/remove": data["notice"] = remove_source(form)
                elif self.path == "/source":
                    data["notice"] = add_source(form.get("url", ""), form.get("theme") if form.get("theme") in data["themes"] else "", form.get("selector", "").strip()[:200])
                else:
                    p = state()["proposals"].get(form.get("feed"))   # only what was proposed
                    if p:
                        data["notice"] = add_source(p["feed"], p["theme"])
                        if data["notice"].startswith(("Ajouté", "Refusé")): update(lambda s: s["proposals"].pop(p["feed"], None))
            except Exception as e:
                print("source change failed", type(e).__name__, e, flush=True)
                data["notice"] = "L'opération a échoué."
            threading.Thread(target=sort_articles, daemon=True).start()
            return self.reply(303, location="/?v=sources")
        self.reply(404)


if __name__ == "__main__":
    threading.Thread(target=loop, daemon=True).start()
    ThreadingHTTPServer(("0.0.0.0", 8085), Page).serve_forever()
