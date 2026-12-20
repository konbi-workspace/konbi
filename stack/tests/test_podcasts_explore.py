"""Podcasts and Explore of news-service, without a network. Run in its image:
docker run --rm -v $PWD:/stack:ro -w /stack konbi-news-service:1.0.0 python -m unittest tests/test_podcasts_explore.py"""
import os, sys, tempfile, unittest

sys.path.insert(0, os.path.join(os.path.dirname(os.path.dirname(os.path.abspath(__file__))), "news-service"))
import threading, urllib.request
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
import explore, podcasts, reader, service, sources

FEED = b"""<?xml version="1.0"?><rss version="2.0" xmlns:itunes="http://www.itunes.com/dtds/podcast-1.0.dtd"><channel>
<title>Ma radio</title><itunes:author>Ana</itunes:author><itunes:image href="https://img.test/c.jpg"/>
<item><title>Deux</title><guid>g2</guid><pubDate>Tue, 02 Dec 2026 10:00:00 +0000</pubDate><itunes:duration>1:02:03</itunes:duration>
<enclosure url="https://cdn.test/2.mp3" type="audio/mpeg" length="123"/><description>&lt;p&gt;Le   texte&lt;/p&gt;</description></item>
<item><title>Un</title><guid>g1</guid><pubDate>Mon, 01 Dec 2026 10:00:00 +0000</pubDate><enclosure url="https://cdn.test/1.mp3" type="audio/mpeg" length="5"/></item>
<item><title>Sans son</title><guid>g0</guid></item></channel></rss>"""


class Fake:
    """Miniflux, as far as podcasts.py asks."""
    def __init__(self):
        self.feeds, self.calls, self.read = [], [], set()
        self.entries = [{"id": 7, "title": "Deux", "published_at": "2026-12-02T10:00:00Z", "content": "<p>x</p>", "status": "unread", "feed_id": 1,
                         "enclosures": [{"id": 1, "url": "https://cdn.test/2.mp3", "mime_type": "audio/mpeg", "size": 123}],
                         "feed": {"category": {"title": reader.PODCASTS}}}]
    def __call__(self, method, path, body=None, raw_answer=False):
        self.calls.append((method, path, body))
        if (method, path) == ("GET", "/v1/feeds"): return self.feeds
        if method == "PUT" and path.startswith("/v1/feeds/"):
            next(f for f in self.feeds if str(f["id"]) == path.rsplit("/", 1)[1])["category"] = {"id": 3, "title": reader.PODCASTS}
            return {}
        if method == "POST" and path == "/v1/feeds":
            self.feeds.append({"id": 1, "title": "Ma radio", "feed_url": body["feed_url"], "site_url": "", "category": {"id": 3, "title": reader.PODCASTS}})
            return {"feed_id": 1}
        if path == "/v1/feeds/counters": return {"unreads": {"1": 1}}
        if "/entries" in path and path.startswith("/v1/feeds/"): return {"entries": self.entries}
        if path.startswith("/v1/entries?"): return {"entries": self.entries}
        if path == "/v1/entries/7": return self.entries[0]
        if method == "PUT" and path == "/v1/entries": return None
        raise AssertionError((method, path))


class Reader:
    person = "ana"
    def __init__(self): self.miniflux = Fake()
    def category(self, name): return 3


class Parsing(unittest.TestCase):
    def test_a_feed_gives_its_episodes_with_sound_newest_first(self):
        orig, sources.public = sources.public, lambda url: True
        try: show = podcasts.parse(FEED)
        finally: sources.public = orig
        self.assertEqual([e["title"] for e in show["episodes"]], ["Deux", "Un"])
        self.assertEqual((show["title"], show["author"], show["image"]), ("Ma radio", "Ana", "https://img.test/c.jpg"))
        self.assertEqual(show["episodes"][0]["duration"], 3723)
        self.assertEqual(show["episodes"][0]["summary"], "Le texte")

    def test_a_feed_without_sound_is_not_a_podcast(self):
        self.assertIsNone(podcasts.parse(b"<rss><channel><title>t</title><item><title>a</title></item></channel></rss>"))


class Shows(unittest.TestCase):
    def setUp(self):
        self.reader, self.folder = Reader(), tempfile.mkdtemp()
        self.casts = podcasts.Podcasts(self.reader, self.folder)
        self.public, sources.public = sources.public, lambda url: True
        self.fetch, sources.fetch = sources.fetch, lambda url, most=0: (FEED, url)

    def tearDown(self):
        sources.public, sources.fetch = self.public, self.fetch

    def test_an_episode_under_way_is_listed_until_it_is_heard(self):
        self.casts.add("https://radio.test/feed")
        self.reader.miniflux.feeds[0]["id"] = 1
        self.assertTrue(self.casts.progress("7", 90, False))
        self.assertEqual([(e["id"], e["pos"], e["show"]) for e in self.casts.shows()["started"]], [(7, 90, 1)])
        self.casts.progress("7", 0, True)
        self.assertEqual(self.casts.shows()["started"], [])

    def test_a_show_already_followed_in_feed_is_moved(self):
        self.reader.miniflux.feeds.append({"id": 5, "title": "Cyber", "feed_url": "https://radio.test/feed", "site_url": "", "category": {"id": 9, "title": "News"}})
        orig = sources.public, sources.fetch
        sources.public, sources.fetch = lambda url: True, lambda url, most: (FEED, url)
        try: said = self.casts.add("https://radio.test/feed")
        finally: sources.public, sources.fetch = orig
        self.assertEqual(said, {"result": "moved", "id": 5})
        self.assertEqual([f["id"] for f in self.casts.mine()], [5])
        self.assertFalse([c for c in self.reader.miniflux.calls if c[0] == "POST"])

    def test_a_show_is_followed_in_the_podcast_category_once(self):
        self.assertEqual(self.casts.add("https://radio.test/feed")["result"], "added")
        self.assertEqual(self.casts.add("https://radio.test/feed")["result"], "known")
        self.assertEqual(self.reader.miniflux.calls[1][2]["category_id"], 3)
        self.assertEqual(self.casts.add("ftp://x")["result"], "bad")

    def test_episodes_and_how_far_one_was_heard(self):
        self.casts.add("https://radio.test/feed")
        self.assertEqual(self.casts.shows()["shows"][0]["unplayed"], 1)
        self.assertTrue(self.casts.progress(7, 61.9, False))
        episode = self.casts.show(1)["episodes"][0]
        self.assertEqual((episode["pos"], episode["done"]), (61, False))
        self.assertTrue(self.casts.progress(7, 0, True))
        self.assertEqual(self.reader.miniflux.calls[-1], ("PUT", "/v1/entries", {"entry_ids": [7], "status": "read"}))
        self.assertEqual(self.casts.show(1)["episodes"][0]["pos"], 0)
        self.assertEqual(self.casts.sound_url(7), "https://cdn.test/2.mp3")


class Exploring(unittest.TestCase):
    def setUp(self):
        self.ex = explore.Explorer(tempfile.mkdtemp())

    def test_the_directory_is_a_tree_of_categories(self):
        names = [c["name"] for c in self.ex.tree()]
        self.assertIn("Actualités", names)
        self.assertGreater(len(self.ex.entries), 200)
        self.assertEqual(len({e["id"] for e in self.ex.entries}), len(self.ex.entries))

    def test_the_front_page_has_categories_only_and_the_podcasts_a_tree_of_their_own(self):
        self.assertEqual(self.ex.view()["items"], [])
        shows = [e for e in self.ex.entries if e["kind"] == "podcast"]
        self.assertTrue(shows)
        self.assertTrue(all(e["url"].startswith("http") and e["cat"] for e in shows))
        tree = self.ex.view(kind="podcast")["categories"]
        self.assertEqual(sum(c["count"] for c in tree), len(shows))
        first = shows[0]
        got = self.ex.view(kind="podcast", cat=first["cat"], shows={first["url"]})["items"]
        self.assertTrue(next(i for i in got if i["id"] == first["id"])["followed"])

    def test_filters_by_category_language_and_readability(self):
        first, second = self.ex.entries[0], self.ex.entries[1]
        self.ex.info.data["info"][first["id"]] = {"lang": "en", "ok": True, "paid": False, "feed": "", "at": 1}
        self.ex.info.data["info"][second["id"]] = {"lang": "fr", "ok": True, "paid": True, "feed": "", "at": 1}
        got = self.ex.view(cat=first["cat"], lang="en")["items"]
        self.assertEqual([i["id"] for i in got], [first["id"]])
        self.assertEqual([i["id"] for i in self.ex.view(cat=first["cat"], readable=True)["items"]], [first["id"]])   # the paid one and the unknown ones are out
        self.assertEqual(self.ex.view(cat=first["cat"], sub=first["sub"])["items"][0]["id"], first["id"])
        followed = self.ex.view(cat=first["cat"], followed={explore.host_of(first["url"])})["items"][0]
        self.assertTrue(followed["followed"])


DATA = bytes(range(256)) * 40


class Upstream(BaseHTTPRequestHandler):
    ranges = True
    def log_message(self, *a): pass
    def do_GET(self):
        wanted = self.headers.get("Range")
        if wanted and self.ranges:
            a, _, b = wanted[6:].partition("-")
            a, b = int(a), min(int(b), len(DATA) - 1)
            self.send_response(206); self.send_header("Content-Range", f"bytes {a}-{b}/{len(DATA)}"); body = DATA[a:b + 1]
        else:
            self.send_response(200); body = DATA
        self.send_header("Content-Type", "audio/mpeg"); self.send_header("Content-Length", str(len(body))); self.end_headers(); self.wfile.write(body)


class Sound(unittest.TestCase):
    def serve(self, ranges):
        up = type("U", (Upstream,), {"ranges": ranges})
        a = ThreadingHTTPServer(("127.0.0.1", 0), up)
        mid = type("M", (service.Base,), {"do_GET": lambda self: self.sound(f"http://127.0.0.1:{a.server_port}/x.mp3", self.headers.get("Range")),
                                          "log_message": lambda *x: None})
        b = ThreadingHTTPServer(("127.0.0.1", 0), mid)
        for x in (a, b): threading.Thread(target=x.serve_forever, daemon=True).start()
        self.addCleanup(lambda: [x.shutdown() for x in (a, b)])
        return b.server_port

    def setUp(self):
        self.public, sources.public = sources.public, lambda url: True
        self.addCleanup(lambda: setattr(sources, "public", self.public))

    def get(self, port, wanted):
        res = urllib.request.urlopen(urllib.request.Request(f"http://127.0.0.1:{port}/", headers={"Range": wanted}))
        return res.status, res.headers.get("Content-Range"), res.read()

    def test_a_piece_comes_with_its_range_where_the_server_knows_ranges(self):
        self.assertEqual(self.get(self.serve(True), "bytes=10-19"), (206, f"bytes 10-19/{len(DATA)}", DATA[10:20]))

    def test_and_is_cut_where_it_does_not(self):
        self.assertEqual(self.get(self.serve(False), "bytes=300-309"), (206, f"bytes 300-309/{len(DATA)}", DATA[300:310]))
        self.assertEqual(self.get(self.serve(False), f"bytes={len(DATA) - 5}-"), (206, f"bytes {len(DATA) - 5}-{len(DATA) - 1}/{len(DATA)}", DATA[-5:]))



class DirectoryPictures(unittest.TestCase):
    def test_a_show_of_the_directory_has_its_picture_kept_small(self):
        ex = explore.Explorer(tempfile.mkdtemp())
        key = next(iter(ex.pictured))
        ex.pictured = {key: ex.pictured[key]}
        self.assertIsNone(ex.cover(key))
        orig, explore.pictures.shrink = explore.pictures.shrink, lambda *a: b"jpeg"
        try: ex.fetch_covers()
        finally: explore.pictures.shrink = orig
        self.assertEqual(ex.cover(key), b"jpeg")
        self.assertIsNone(ex.cover("../etc"))

    def test_the_picture_address_stays_on_the_server(self):
        items = explore.Explorer(tempfile.mkdtemp()).view(kind="podcast", cat="Radio Nova")["items"]
        self.assertTrue(items and all(i["pic"] and "image" not in i for i in items))

if __name__ == "__main__":
    unittest.main()
