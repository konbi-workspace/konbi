"""Article pictures, fetched and made small here, so that no reader's browser calls another site."""
import hashlib, io, threading, urllib.parse
from concurrent.futures import ThreadPoolExecutor
from PIL import Image
import sources

KEEP = 1500
small, announced, queued, pool = {}, {}, set(), ThreadPoolExecutor(3)      # key → JPEG, or None
lock = threading.Lock()


def key(url):
    return hashlib.sha256(url.encode()).hexdigest()[:24]


def shrink(url):
    try:
        image = Image.open(io.BytesIO(sources.fetch(url)[0]))
        if image.width < 120 or image.height < 80: return None
        image.thumbnail((360, 360))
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
                found = (a["img"] and shrink(a["img"])) or None
                if not found:
                    address = page_picture(a["url"])
                    found = shrink(address) if address else None
                if found: break
        finally:
            with lock:
                small[k] = found
                while len(small) > KEEP: small.pop(next(iter(small)))
                queued.discard(k)
    pool.submit(run)


def have(url):
    k = key(url)
    return k if small.get(k) else None
