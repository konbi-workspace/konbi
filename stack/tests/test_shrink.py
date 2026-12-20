"""PDF "Reduce size" (sftpgo-hooks shrink.py, shrink_engine.py), with the real Ghostscript:
  docker compose run --rm --no-deps -T -v "$PWD/tests:/tests:ro" sftpgo-hooks python3 /tests/test_shrink.py"""
import io, json, os, sys, tempfile, threading, unittest, zlib
from http.server import ThreadingHTTPServer
from unittest import mock
sys.path.insert(0, "/app")
import key_routes, shrink, shrink_engine

def pdf(side=1600, pages=2):
    """A PDF of `pages` pages sharing one large, noisy picture shown 200 points wide."""
    picture = zlib.compress(os.urandom(side * side // 4) * 4 * 3, 1)
    kids = " ".join(f"{5 + i} 0 R" for i in range(pages))
    draw = b"q 200 0 0 200 50 50 cm /I Do Q"
    objects = [b"<</Type/Catalog/Pages 2 0 R>>", f"<</Type/Pages/Kids[{kids}]/Count {pages}>>".encode(),
               f"<</Type/XObject/Subtype/Image/Width {side}/Height {side}/ColorSpace/DeviceRGB/BitsPerComponent 8/Filter/FlateDecode/Length {len(picture)}>>stream\n".encode() + picture + b"\nendstream",
               f"<</Length {len(draw)}>>stream\n".encode() + draw + b"\nendstream"]
    objects += [b"<</Type/Page/Parent 2 0 R/MediaBox[0 0 300 300]/Resources<</XObject<</I 3 0 R>>>>/Contents 4 0 R>>"] * pages
    out, at = io.BytesIO(), []
    out.write(b"%PDF-1.4\n")
    for n, body in enumerate(objects, 1):
        at.append(out.tell()); out.write(f"{n} 0 obj".encode() + body + b"endobj\n")
    x = out.tell()
    out.write(f"xref\n0 {len(objects) + 1}\n0000000000 65535 f \n".encode() + b"".join(f"{o:010} 00000 n \n".encode() for o in at))
    out.write(f"trailer<</Size {len(objects) + 1}/Root 1 0 R>>\nstartxref\n{x}\n%%EOF".encode())
    return out.getvalue()

class FakeFiles:
    def __init__(self, files): self.files = dict(files)
    def listing(self, folder): return {p.rsplit("/", 1)[1]: {"size": len(b)} for p, b in self.files.items() if (p.rsplit("/", 1)[0] or "/") == folder}
    def open(self, route, path, data=None, headers=None):
        if data is None: return io.BytesIO(self.files[path])
        self.files[path] = data.read(); return io.BytesIO()

class Engine(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        shrink_engine.Handler.log_message = lambda *a: None
        cls.server = ThreadingHTTPServer(("127.0.0.1", 0), shrink_engine.Handler)
        threading.Thread(target=cls.server.serve_forever, daemon=True).start()
        shrink.ENGINE = "http://127.0.0.1:%d" % cls.server.server_address[1]
        cls.big = pdf()

    @classmethod
    def tearDownClass(cls): cls.server.shutdown(); cls.server.server_close()

    def test_a_copy_beside_the_original_which_stays(self):
        files = FakeFiles({"/scans/a.pdf": self.big})
        done = shrink.convert(files, "/scans/a.pdf", "medium", "small")
        self.assertEqual(done["result"], "/scans/a (small).pdf")
        self.assertLess(done["after"], done["before"] / 4)
        self.assertEqual(files.files["/scans/a.pdf"], self.big)
        self.assertTrue(files.files[done["result"]].startswith(b"%PDF"))
        self.assertEqual(shrink.convert(files, "/scans/a.pdf", "strong", "small")["result"], "/scans/a (small 2).pdf")

    def test_nothing_saved_when_it_would_not_be_smaller(self):
        files = FakeFiles({"/a.pdf": pdf(side=4, pages=1)})                       # nothing to gain
        self.assertNotIn("result", shrink.convert(files, "/a.pdf", "strong", "small"))
        self.assertEqual(len(files.files), 1)

    def test_a_sent_file_comes_back_smaller_and_nothing_is_kept(self):
        small = shrink.once("ann", "medium", io.BytesIO(self.big), len(self.big))
        self.assertTrue(small.startswith(b"%PDF"))
        self.assertLess(len(small), len(self.big) / 4)
        self.assertEqual(shrink._sending, set())

    def test_a_sent_file_is_bounded_and_checked(self):
        for level, size, code in (("huge", 10, "bad level"), ("medium", 0, "too large"),
                                  ("medium", shrink.SENT_LIMIT + 1, "too large"), ("medium", 100, "cut short"), ("medium", 5, "damaged")):
            with self.assertRaises(shrink.Error) as refused: shrink.once("ann", level, io.BytesIO(b"hello"), size)
            self.assertEqual(refused.exception.code, code)
        self.assertEqual(shrink._sending, set())

    def test_what_is_not_a_pdf_is_refused(self):
        files = FakeFiles({"/a.pdf": b"not a pdf at all"})
        with self.assertRaises(shrink.Error) as e: shrink.convert(files, "/a.pdf", "medium", "small")
        self.assertEqual(e.exception.code, "damaged"); self.assertEqual(len(files.files), 1)

class Asking(unittest.TestCase):
    def test_the_shrinker_may_not_ask_us_anything(self):
        server = shrink.Server.__new__(shrink.Server)
        with mock.patch.object(shrink, "shrinker_addresses", lambda: {"10.9.0.2"}):
            self.assertFalse(server.verify_request(None, ("10.9.0.2", 1)))
            self.assertTrue(server.verify_request(None, ("10.9.0.3", 1)))

    def test_paths_words_and_levels(self):
        for bad in ("a.pdf", "/a/../b.pdf", "/a.txt", "/a\n.pdf", "", None):
            with self.assertRaises(shrink.Error, msg=repr(bad)): shrink.clean_path(bad)
        for bad in ("a/b", "x" * 21, "(x)"):
            with self.assertRaises(shrink.Error, msg=bad): shrink.clean_word(bad)
        with self.assertRaises(shrink.Error): shrink.submit("a", "a@x", "/a.pdf", "tiny")

    def test_jobs_are_their_askers_and_one_at_a_time(self):
        gate = threading.Event()
        def slow(*a): gate.wait(10); return {"before": 2, "after": 1, "result": "/a (small).pdf"}
        with mock.patch.object(shrink, "do", slow):
            job = shrink.submit("alice", "a@x", "/a.pdf", "medium")
            with self.assertRaises(shrink.Error) as e: shrink.submit("alice", "a@x", "/b.pdf", "medium")
            self.assertEqual(e.exception.status, 429)
            with self.assertRaises(shrink.Error): shrink.status("bob", job)
            gate.set()
            for _ in range(100):
                if shrink.status("alice", job)["state"] == "done": break
                threading.Event().wait(0.05)
        self.assertEqual(shrink.status("alice", job), {"state": "done", "result": "/a (small).pdf", "before": 2, "after": 1})

    def test_drive_s_key_opens_the_routes(self):
        for method, path in (("POST", "/drive/shrink"), ("GET", "/drive/shrink/ab_C-1")):
            self.assertTrue(key_routes.allowed("drive-projects", method, path))
            self.assertFalse(key_routes.allowed("admin", method, path))

if __name__ == "__main__":
    unittest.main()
