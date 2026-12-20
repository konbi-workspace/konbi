"""Article pictures, fetched and made small here, so that no reader's browser calls another site."""
import hashlib, io, threading, urllib.parse
from concurrent.futures import ThreadPoolExecutor
from PIL import Image
import sources

KEEP, KEEP_LARGE = 1500, 200
asked, large = {}, {}      # the pictures shown large: key → address, key → JPEG
came_from = {}             # key of an article's picture → the address it was made from
small, announced, queued, pool = {}, {}, set(), ThreadPoolExecutor(3)      # key → JPEG, or None
lock = threading.Lock()


def key(url):
    return hashlib.sha256(url.encode()).hexdigest()[:24]


def shrink(url, side=360, wide=120, high=80, most=12_000_000):
    try:
        image = Image.open(io.BytesIO(sources.fetch(url, most)[0]))
        if image.width < wide or image.height < high: return None
        image.draft("RGB", (side * 2, side * 2))                 # a big JPEG is read at a fraction of its size
        image.thumbnail((side, side))
        out = io.BytesIO()
        image.convert("RGB").save(out, "JPEG", quality=78)
        return out.getvalue()
    except Exception:
        return None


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
        while len(announced) > 4000: announced.pop(next(iter(announced)), None)
    return announced[url]


def want(article, others):
    """Fetch an article's picture behind the page: its feed's, its page's, else another telling's."""
    k = key(article["url"])
    with lock:
        if k in small or k in queued: return
        queued.add(k)
    def run():
        found = None
        try:
            for a in (article, *others[:2]):
                address = a["img"]
                found = (address and shrink(address)) or None
                if not found:
                    address = page_picture(a["url"])
                    found = shrink(address) if address else None
                if found:
                    came_from[k] = address
                    break
        finally:
            with lock:
                small[k] = found
                while len(small) > KEEP:
                    old = next(iter(small))
                    small.pop(old)
                    came_from.pop(old, None)
                queued.discard(k)
    pool.submit(run)


def later(url):
    """The key of a picture inside an article: fetched when the reader asks for it."""
    k = key("large " + url)
    with lock:
        asked[k] = url
        while len(asked) > 4000: asked.pop(next(iter(asked)))
    return k


def get(k):
    with lock:
        found, url = small.get(k) or large.get(k), asked.get(k)
    if found or not url: return found
    found = shrink(url, 900, 60, 40, 16_000_000)
    if found:
        with lock:
            large[k] = found
            while len(large) > KEEP_LARGE: large.pop(next(iter(large)))
    return found


def kept(k):
    """A picture that is already made, or None; never fetches (get() may, for a picture inside an article)."""
    with lock: return small.get(k) or large.get(k)


def have_large(url):
    """The key of the large version of an article's picture, once the small one is there."""
    address = came_from.get(key(url))
    return later(address) if address else have(url)


def have(url):
    k = key(url)
    return k if small.get(k) else None
