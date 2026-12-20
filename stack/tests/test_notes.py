"""notes.py: what goes wrong quietly is said in the log, once in a while; a broken state file is kept."""
import contextlib, io, json, os, sys, tempfile, unittest
sys.path.insert(0, "/app")
import notes

class Notes(unittest.TestCase):
    def setUp(self): notes._said.clear()

    def said(self, fn):
        out = io.StringIO()
        with contextlib.redirect_stdout(out): result = fn()
        return result, out.getvalue()

    def test_a_missing_file_is_the_default_and_silent(self):
        got, out = self.said(lambda: notes.read_json("/nonexistent/x.json", {"a": 1}))
        self.assertEqual((got, out), ({"a": 1}, ""))

    def test_a_good_file_is_read(self):
        with tempfile.TemporaryDirectory() as d:
            p = os.path.join(d, "s.json"); json.dump({"k": 2}, open(p, "w"))
            self.assertEqual(notes.read_json(p, {}), {"k": 2})

    def test_a_broken_file_is_said_once_and_kept(self):
        with tempfile.TemporaryDirectory() as d:
            p = os.path.join(d, "s.json"); open(p, "w").write("{not json")
            got, out = self.said(lambda: notes.read_json(p, {}))
            self.assertEqual(got, {}); self.assertIn("not valid JSON", out)
            self.assertEqual(open(p + ".corrupt").read(), "{not json")
            _, again = self.said(lambda: notes.read_json(p, {}))
            self.assertEqual(again, "")                       # not said twice within ten minutes

    def test_the_same_note_waits_and_another_does_not(self):
        _, out = self.said(lambda: (notes.note("a", "one"), notes.note("a", "two"), notes.note("b", "three")))
        self.assertEqual(out, "one\nthree\n")

if __name__ == "__main__":
    unittest.main()
