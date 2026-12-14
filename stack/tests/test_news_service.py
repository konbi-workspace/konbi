"""news-service without a network. Run in its image:
docker run --rm -v $PWD:/stack:ro -w /stack konbi-news-service:1.0.0 python -m unittest tests/test_news_service.py"""
import hashlib, hmac, json, os, sys, tempfile, threading, time, unittest, urllib.error, urllib.request
from http.server import ThreadingHTTPServer

import numpy as np

sys.path.insert(0, os.path.join(os.path.dirname(os.path.dirname(os.path.abspath(__file__))), "news-service"))
import article, reader, service, translation

SECRET = b"s" * 40


class Directory:
    def member(self, person): return person == "ana"
    def by_mail(self, address): return address.split("@")[0]


class Themes(unittest.TestCase):
    names = ["Lyon", "Privacy", "Tech"]
    wished = {"Lyon": {"words": ["lyon"]}, "Privacy": {"words": ["rgpd"]}, "Tech": {"words": [], "broad": True}}

    def pick(self, own, title, sims):
        return reader.choose(own, title, np.array(sims), self.names, self.wished, [0, 1], {2})[0]

    def test_a_feed_about_one_thing_gives_its_theme(self):
        self.assertEqual(self.pick("Lyon", "le rgpd", [0, 0.9, 0]), "Lyon")

    def test_a_broad_feed_gives_way_to_a_precise_theme(self):
        self.assertEqual(self.pick("Tech", "le rgpd à dix ans", [0, 0.2, 0.9]), "Privacy")
        self.assertEqual(self.pick("Tech", "nouveau téléphone", [0, 0.1, 0.9]), "Tech")

    def test_nothing_close_is_no_theme(self):
        self.assertIsNone(self.pick("All", "météo", [0.1, 0.1, 0.1]))


class Offers(unittest.TestCase):
    def test_languages_take_turns(self):
        offers = [{"n": 1, "lang": "fr"}, {"n": 2, "lang": "fr"}, {"n": 3, "lang": "de"}, {"n": 4, "lang": "fr"}, {"n": 5}]
        self.assertEqual([p["n"] for p in reader.mixed(offers, 4)], [1, 3, 5, 2])


class Engine:
    def has(self, source, target): return True
    def __call__(self, texts, source, target): return [f"{target}:{t}" for t in texts]


class Translation(unittest.TestCase):
    def test_the_language_of_a_text(self):
        self.assertEqual(translation.detect("The new release of the kernel is out with a fix"), "en")
        self.assertEqual(translation.detect("La nouvelle version du noyau est sortie avec un correctif"), "fr")
        self.assertEqual(translation.detect("Die neue Version ist mit einem Fix für den Kernel da"), "de")
        self.assertEqual(translation.detect("El equipo publica una versión con más mejoras para los usuarios"), "es")
        self.assertEqual(translation.detect("Il nuovo rilascio della squadra è disponibile anche per gli utenti"), "it")
        self.assertEqual(translation.detect("La marca presenta un nuevo modelo del que se habla en la red, con la cámara de los grandes"), "es")
        self.assertEqual(translation.detect("La marque présente un nouveau modèle dont on parle, avec la caméra des plus grands et le prix que l'on sait"), "fr")
        self.assertEqual(translation.detect("新しいバージョンがリリースされました"), "ja")
        self.assertEqual(translation.sentences("新版が出ました。詳細は後日。"), ["新版が出ました。", "詳細は後日。"])
        asked = []
        class Pivot(translation.Models):
            def direct(self, source, target): return (source, target) in {("ja", "en"), ("en", "fr")}
        self.assertTrue(Pivot("").has("ja", "fr"))
        self.assertFalse(Pivot("").has("fr", "ja"))
        self.assertIsNone(translation.detect("Nvidia Reflex 2"))

    def test_what_is_missing_comes_behind_and_sentences_go_one_by_one(self):
        t = translation.Translator(Engine())
        self.assertTrue(t.want([("One. Two.", "en", "fr")]))
        for _ in range(100):
            if t.get("One. Two.", "en", "fr"): break
            time.sleep(0.05)
        self.assertEqual(t.get("One. Two.", "en", "fr"), "fr:One. fr:Two.")
        self.assertFalse(t.want([("One. Two.", "en", "fr"), ("x", "fr", "fr"), ("y", None, "fr")]))
        self.assertEqual(t.now(["Three"], "en", "de"), ["de:Three"])


class Article(unittest.TestCase):
    def test_a_page_becomes_plain_blocks(self):
        found = article.blocks('''<h2>Title</h2><script>alert(1)</script><p onclick="x()">One <b>bold</b>
            <a href="/two">link</a>.</p><ul><li><p>item</p></li></ul><img src="pic.jpg" onerror="x()">
            <img src="https://t.test/dot.gif" width="1"><a href="javascript:alert(1)">no</a>
            <form><p>sign up</p></form>''', "https://a.test/x/1")
        self.assertEqual([b["type"] for b in found], ["h", "p", "li", "img", "p"])
        self.assertEqual("".join(r["t"] for r in found[1]["runs"]), "One bold link.")
        self.assertEqual(found[1]["runs"][3]["href"], "https://a.test/two")
        self.assertEqual(found[3], {"type": "img", "src": "https://a.test/x/pic.jpg"})
        self.assertEqual(found[4], {"type": "p", "runs": [{"t": "no"}]})
        self.assertNotIn("alert", json.dumps(found))


    def test_a_whole_page_leaves_its_header_and_footer(self):
        found = article.blocks("<header>Site</header><p>Text</p><aside>Ads</aside><footer>Legal</footer>", "https://a.test/", whole_page=True)
        self.assertEqual([article.words(b) for b in found], ["Text"])

    def test_noise_lines_go_and_the_article_stays(self):
        text = "A sentence of the article. " * 30
        p = lambda t: {"type": "p", "runs": [{"t": t}]}
        found = [p("Menu"), p("4 min"), p("Ne plus voir cette pub"), p(text), p("NE PLUS VOIR CETTE PUB"), {"type": "h", "runs": [{"t": "Clair"}]},
                 p("Annonce maison 3"), p("The end."), p("Signaler une erreur dans le texte"), p("10.12.2026 17:47")]
        kept = article.clean(found, r"annonce maison \d+")
        self.assertEqual([article.words(b) for b in kept], [text, "Clair", "The end."])
        short = [p("Short"), p("Partager l'article"), p("kept")]
        self.assertEqual(article.clean(short), short)
        self.assertIsNone(article.expression("("))
        self.assertTrue(all(e for rules in article.NOISE.values() for e in rules))

    def test_source_code_shown_as_words_goes_but_not_from_code(self):
        embed = '<blockquote class="wp-embedded-content"><a href="https://a.test/">Title</a></blockquote><iframe sandbox="allow-scripts"></iframe>'
        found = [{"type": kind, "runs": [{"t": t}]} for kind, t in (("p", embed), ("pre", embed), ("p", "The <p> tag opens a paragraph."))]
        self.assertEqual([b["type"] for b in article.clean(found)], ["pre", "p"])

    def test_lists_of_choices_stuck_together_go(self):
        menu = "- Filtrer par ville -Albigny-sur-SaôneAnseBronCharlyChassieuCorbasCraponneDardillyEcullyFeyzinGenayGivorsGrigny"
        prose = "The PlayStation and the iPhone. McDonald sells on eBay. " * 4
        found = [{"type": "p", "runs": [{"t": t}]} for t in (menu, prose)]
        self.assertEqual([article.words(b) for b in article.clean(found)], [prose])

    def test_the_site_around_the_article_goes(self):
        text = "A sentence of the article. " * 30
        menu = "".join(f'<ul><li><a href="/{i}">Menu {i}</a></li></ul>' for i in range(3))
        found = article.blocks(f'<p>Subscribe</p><h1>The Title!</h1><p>{text}</p><p>See <a href="/x">this</a>.</p>{menu}<h2>More</h2>', "https://a.test/")
        self.assertEqual([b["type"] for b in article.tidy(found, "The title")], ["p", "p"])


class Edges(unittest.TestCase):
    text = "A sentence of the article, long enough to be one. " * 8

    def block(self, text, kind="p"): return {"type": kind, "runs": [{"t": text}]}

    def left(self, found, title="A title"): return [article.words(b) for b in article.tidy(found, title)]

    def test_a_sites_frame_goes_whatever_its_words(self):
        b = self.block
        found = [b("Support us and read everything without ads"), b("Trending"), b("Menu"), b("Search", "li"), b("Home", "li"),
                 b("BioShock: a remake for 2028 and a new episode", "li"), b(self.text), b(self.text), b("Subscribers"), b("More news", "h")]
        self.assertEqual(self.left(found, "BioShock : a remake for 2028 and a new episode"), [self.text, self.text])

    def test_empty_labels_at_the_end_go(self):
        b = self.block
        found = [b(self.text), b(self.text), b("Places:"), b("Address :"), b("Phone :")]
        self.assertEqual(self.left(found), [self.text, self.text])

    def test_what_belongs_to_the_article_stays(self):
        b = self.block
        found = [b("A subtitle that is the article's own", "h"), b(self.text), b("A part", "h"),
                 b(self.text + "Here is the list:"), b("one", "li"), b("two", "li")]
        self.assertEqual(self.left(found), [article.words(x) for x in found])
        short = [b("Menu"), b("A short note.")]
        self.assertEqual(self.left(short), ["Menu", "A short note."])


class Excerpts(unittest.TestCase):
    def reader(self, length):
        self.calls = []
        feed = {"id": 1, "feed_url": "https://a.test/rss", "site_url": "https://a.test/", "title": "A", "category": {"title": "Lyon"}}
        entries = [{"id": n, "url": f"https://a.test/{n}", "title": "t"} for n in range(4)]
        def miniflux(method, path, body=None, raw_answer=False):
            self.calls.append((method, path))
            if path == "/v1/categories": return [{"id": 7, "title": "All"}]
            if path == "/v1/feeds": return [feed] if method == "GET" else {"feed_id": 1}
            if "/entries?" in path: return {"entries": entries}
            return {"content": f"<p>{path.split('/')[3] * length}</p>"}
        r = reader.Reader("ana", tempfile.mkdtemp(), miniflux, reader.Shared(tempfile.mkdtemp()))
        reader.sources.public = lambda url: True
        return r

    def setUp(self):
        was = reader.sources.public, reader.sources.fetch, reader.sources.paid_share
        self.addCleanup(lambda: (setattr(reader.sources, "public", was[0]), setattr(reader.sources, "fetch", was[1]), setattr(reader.sources, "paid_share", was[2])))
        reader.sources.fetch = lambda url: (b"<rss/>", url)
        reader.sources.paid_share = lambda urls: (0.0, 0)

    def test_a_source_of_excerpts_is_refused_when_added(self):
        self.assertEqual(self.reader(100).follow("https://a.test/rss", "")["result"], "excerpt")
        self.assertIn(("DELETE", "/v1/feeds/1"), self.calls)
        self.assertEqual(self.reader(2000).follow("https://a.test/rss", "")["result"], "added")
        self.assertNotIn(("DELETE", "/v1/feeds/1"), self.calls)

    def test_a_source_of_excerpts_already_followed_goes(self):
        r = self.reader(100)
        self.assertEqual((r.vet(), r.s["removed"]), (1, ["https://a.test/rss"]))
        self.assertEqual(self.reader(2000).vet(), 0)


class Frame(unittest.TestCase):
    def test_a_line_that_other_articles_of_a_site_have_goes(self):
        shared = reader.Shared(tempfile.mkdtemp())
        p = lambda t, kind="p": {"type": kind, "runs": [{"t": t}]}
        for n in range(3):
            shared.seen(f"https://a.test/{n}", [p(f"Own words {n}"), p("Success !"), p("Part", "h")])
        shared.seen("https://b.test/1", [p("Own words 0")])
        left = shared.unframe("https://a.test/0", [p("Own words 0"), p("Success !"), p("Part", "h")])
        self.assertEqual([article.words(b) for b in left], ["Own words 0", "Part"])


class Places(unittest.TestCase):
    def setUp(self):
        was = reader.sources.asked
        self.addCleanup(lambda: setattr(reader.sources, "asked", was))

    def test_a_country_or_a_town_is_a_place_and_a_hamlet_is_not(self):
        def found(kind, weight): reader.sources.asked = lambda url, **q: [{"addresstype": kind, "importance": weight, "name": "Japon", "namedetails": {"name:en": "Japan"}}]
        found("country", 0.9)
        self.assertEqual(reader.sources.place("Japon"), ["Japon", "Japan"])
        self.assertIsNone(reader.sources.place("Voyage"))          # the answer is about something else
        for kind, weight in (("hamlet", 0.9), ("village", 0.5), ("city", 0.2)):
            found(kind, weight)
            self.assertIsNone(reader.sources.place("Japon"))

    def test_the_blogs_of_two_directories_each_once(self):
        reader.sources.asked = lambda url, **q: ({"results": [{"website": "https://a.test/"}, {"feedId": "feed/https://b.test/rss"}]}
                                                 if "feedly" in url else {"feeds": [{"URL": "https://c.test/"}, {"URL": "https://a.test/"}]})
        self.assertEqual(reader.sources.blogs(["Japon", "Japan"]), ["https://a.test/", "https://c.test/", "https://b.test/rss"])

    def test_blogs_and_other_sites_take_turns(self):
        offers = [{"n": 1}, {"n": 2}, {"n": 3, "blog": True}, {"n": 4}]
        self.assertEqual([p["n"] for p in reader.shared_out(offers, 3)], [3, 1, 2])


class Search(unittest.TestCase):
    def test_it_starts_once_the_news_are_there_and_again_for_a_new_category(self):
        runs = []
        class Person:
            person, ready, pending, sought = "ana", False, 0, 0.0
            def discover(self): runs.append(1)
        news, r = service.News.__new__(service.News), Person()
        news.active = lambda: [r]
        news.seek(); r.ready, r.pending = True, 1; news.seek()
        self.assertEqual(runs, [])
        r.pending = 0; news.seek(); news.seek()
        self.assertEqual(len(runs), 1)
        r.sought = 0.0; news.seek()
        self.assertEqual(len(runs), 2)


class Mine(unittest.TestCase):
    """What a person does to their own news, with Miniflux stood in for."""
    def setUp(self):
        self.calls = []
        self.feeds = [{"id": 1, "feed_url": "https://a.test/rss", "title": "A", "category": {"title": "Lyon"}, "disabled": False, "crawler": False}]
        def miniflux(method, path, body=None, raw_answer=False):
            self.calls.append((method, path, body))
            if path == "/v1/categories": return [{"id": 7, "title": "All"}]
            return self.feeds if path == "/v1/feeds" else {"id": 7}
        self.r = reader.Reader("ana", tempfile.mkdtemp(), miniflux, reader.Shared(tempfile.mkdtemp()))
        self.r.articles = [{"url": f"https://a.test/{n}", "story": 0 if n < 2 else 1, "theme": "Lyon" if n < 2 else "Paris"} for n in range(3)]

    def test_reading_is_remembered_for_ones_own_articles_only(self):
        self.assertEqual(self.r.mark(["https://a.test/0", "https://other.test/"], True), 2)          # the story's two tellings
        self.assertEqual(list(self.r.s["done"]), ["https://a.test/0", "https://a.test/1"])
        self.r.mark(["https://a.test/0"], False)
        self.assertEqual(self.r.s["done"], {})
        self.assertEqual(self.r.mark_all("Lyon"), 1)                  # one story left there
        self.assertEqual(self.r.mark_all(), 1)                        # only what was not read yet
        self.assertEqual(self.r.mark_all(), 0)

    def test_unread_only_keeps_what_was_read_since_the_visit_began(self):
        for a in self.r.articles: a.update(title="t", feed="f", at=time.time(), score=1.0, img="", lead="")
        reader.pictures.want = lambda *a: None
        shown = lambda since=None: sorted(s["url"] for s in self.r.news(unread=True, since=since)["items"])
        began = self.r.news(unread=True)["since"]
        self.r.mark(["https://a.test/2"], True)
        self.assertIn("https://a.test/2", shown(began))
        self.assertNotIn("https://a.test/2", shown())

    def test_the_counts_are_the_lines_left(self):
        self.r.articles = [{"url": f"https://a.test/{n}", "story": n, "theme": "Lyon", "title": "t", "feed": "f", "at": time.time(), "score": 1.0,
                            "img": "", "lead": ""} for n in range(60)]
        reader.pictures.want = lambda *a: None
        self.r.mark(["https://a.test/0"], True)
        said = self.r.news(unread=True)
        lines = len(said["top"]) + len(said["items"])
        self.assertEqual((lines, said["total"], next(t["count"] for t in said["tags"] if t["name"] == "Lyon")), (59, 59, 59))
        # with the read ones shown, the menu counts them too; the badge still the ones left
        said = self.r.news(unread=False)
        self.assertEqual((said["total"], said["listed"], next(t["count"] for t in said["tags"] if t["name"] == "Lyon")), (59, 60, 60))

    def test_every_category_is_listed_ones_own_first(self):
        self.r.articles = []
        self.r.add_tag("Astronomie")
        self.feeds[0]["site_url"], self.feeds[0]["parsing_error_count"] = "https://a.test/", 0
        self.feeds.append({"id": 2, "feed_url": reader.search_feed("Astronomie"), "title": "s", "category": {"title": "Astronomie"}})
        groups = self.r.sources_view()["groups"]
        self.assertEqual((groups[0]["theme"], groups[0]["search"], groups[0]["followed"]), ("Astronomie", True, []))
        self.assertIn("Paris", [g["theme"] for g in groups])

    def test_nothing_is_remembered_past_two_weeks(self):
        old, new = time.time() - 15 * 86400, time.time()
        self.r.store.update(lambda s: (s["done"].update({"a": old, "b": new}), s["read"].update({"p": {"x": {"at": old, "text": "t"}, "y": {"at": new}, "z": {}}})))
        self.r.forget()
        self.assertEqual((list(self.r.s["done"]), self.r.s["read"]["p"]), (["b"], {"x": {}, "y": {"at": new}, "z": {}}))

    def test_with_no_translation_an_article_is_translated_when_asked(self):
        class Engine:
            def has(self, source, target): return (source, target) == ("en", "fr")
            def __call__(self, texts, source, target): return ["traduit" for _ in texts]
        self.r.shared.translator = translation.Translator(Engine())
        self.r.read = lambda url: {"title": "t", "blocks": [{"type": "p", "runs": [{"t": "x"}]}]}
        self.r.articles = [{"url": "u", "lang": "en"}]
        self.r.set_language("original", "fr")
        self.assertEqual((self.r.translated("u")["title"], self.r.translated("u")["original"]), ("t", True))
        self.assertEqual(self.r.translated("u", asked=True)["title"], "traduit")

    def test_settings_go_to_ones_own_feed_only(self):
        self.assertIsNone(self.r.set_feed(2, {"title": "x"}))
        self.assertTrue(self.r.set_feed(1, {"scraper_rules": " .body ", "disabled": True, "password": "no"}))
        self.assertEqual(self.calls[-1], ("PUT", "/v1/feeds/1", {"scraper_rules": ".body", "disabled": True}))

    def test_busy_as_soon_as_asked(self):
        done = threading.Event()
        self.r.prepare = done.wait
        self.r.prepare_behind()
        self.assertEqual(self.r.pending, 1)
        done.set()

    def test_an_import_takes_web_feeds_not_yet_followed(self):
        taken = []
        done = threading.Event()
        self.r.follow_all = lambda wanted: (taken.extend(wanted), done.set())
        count = self.r.import_sources('''<opml><body><outline text="Lyon"><outline xmlUrl="https://b.test/rss"/></outline>
            <outline xmlUrl="https://a.test/rss"/><outline xmlUrl="file:///etc/passwd"/></body></opml>''')
        self.assertTrue(done.wait(5))
        self.assertEqual((count, taken), (1, [("https://b.test/rss", "Lyon")]))
        self.assertIsNone(self.r.import_sources("not xml"))


class Provisioning(unittest.TestCase):
    def setUp(self):
        folder = tempfile.mkdtemp()
        self.news = service.News(folder, Directory(), "http://nowhere.invalid", "p" * 40, SECRET)
        self.server = ThreadingHTTPServer(("127.0.0.1", 0), service.provision_handler(self.news, SECRET, "http://news-service:8000"))
        threading.Thread(target=self.server.serve_forever, daemon=True).start()
        self.addCleanup(self.server.shutdown)

    def ask(self, user, secret=SECRET, credential="service", ts=None):
        body = json.dumps({"ts": ts or time.time(), "pluginId": "news", "credentialId": credential, "username": user}).encode()
        req = urllib.request.Request(f"http://127.0.0.1:{self.server.server_port}/provision", data=body,
                                     headers={"X-Provision-Signature": hmac.new(secret, body, hashlib.sha256).hexdigest()})
        try:
            with urllib.request.urlopen(req) as r: return r.status, json.load(r)
        except urllib.error.HTTPError as e: return e.code, json.load(e)

    def test_a_member_gets_a_key_of_their_own(self):
        code, said = self.ask("ana@example.test")
        self.assertEqual(code, 200)
        self.assertEqual(self.news.person_of(said["secret"]), "ana")
        self.assertIsNone(self.news.person_of("kn_other"))

    def test_others_are_refused(self):
        self.assertEqual(self.ask("zed@example.test")[0], 403)
        self.assertEqual(self.ask("ana", secret=b"x" * 40)[0], 401)
        self.assertEqual(self.ask("ana", ts=time.time() - 3600)[0], 401)
        self.assertEqual(self.ask("ana", credential="other")[0], 404)


class DeclaredBody(unittest.TestCase):
    def test_only_the_declared_article_body_is_read(self):
        story = "<p>" + "The story goes on and on. " * 12 + "</p>"
        page = ('<html><body><div class="x9_articleBody">' + story + '</div><div class="banner">ad</div>'
                '<ul class="ranking"><li><a href="/1">Another story</a></li></ul></body></html>')
        found = article.blocks(article.declared(page), "https://news.test/", whole_page=True)
        self.assertEqual(1, len(found))
        self.assertNotIn("Another", article.words(found[0]))

    def test_a_page_that_declares_nothing_or_next_to_nothing_is_read_whole(self):
        self.assertEqual("", article.declared("<div><p>text</p></div>"))
        self.assertEqual("", article.declared('<div class="entry-content"><p>Short.</p></div>'))


if __name__ == "__main__":
    unittest.main()
