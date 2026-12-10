"""news-service without a network. Run in its image:
docker run --rm -v $PWD:/stack:ro -w /stack konbi-news-service:1.0.0 python -m unittest tests/test_news_service.py"""
import hashlib, hmac, json, os, sys, tempfile, threading, time, unittest, urllib.error, urllib.request
from http.server import ThreadingHTTPServer

import numpy as np

sys.path.insert(0, os.path.join(os.path.dirname(os.path.dirname(os.path.abspath(__file__))), "news-service"))
import reader, service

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


if __name__ == "__main__":
    unittest.main()
