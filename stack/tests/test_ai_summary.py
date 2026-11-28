"""Unit tests of the project summary (ai_summary.py); no model needed:
  docker compose run --rm --no-deps -T -v "$PWD/tests:/tests:ro" sftpgo-hooks python3 /tests/test_ai_summary.py"""
import datetime as dt, sys, threading, time, unittest
sys.path.insert(0, "/app")
import ai_drafts, ai_summary as s

TODAY = dt.date(2026, 11, 27)      # a Friday
P = {"name": "Dupont villa", "slug": "dupont-villa"}
def mail(n, subject="Window", preview="", date="2026-11-27T09:00:00Z"):
    return {"id": f"m{n}", "from": "Bob", "subject": subject, "preview": preview, "date": date}
BODY = {"lang": "fr", "today": "2026-11-27", "emails": [mail(1), mail(2, "Door")]}

class Actions(unittest.TestCase):
    def day(self, text, sent=TODAY): return s.proposed_day(text, sent, TODAY)
    def test_a_visit_with_a_time_comes_before_a_bare_date(self):
        self.assertEqual(self.day("Conseil le 10 décembre. Visite le 2 décembre à 14h pour mesurer."), "2026-12-02")
        self.assertEqual(self.day("Board on December 10. Visit on December 2 at 2pm."), "2026-12-02")
        self.assertEqual(self.day("Le conseil se réunit le 10 décembre."), "2026-12-10")
    def test_words_count_from_the_day_the_email_was_sent(self):
        self.assertEqual(self.day("Livraison mardi prochain à 9h"), "2026-12-01")
        self.assertIsNone(self.day("See you tomorrow", dt.date(2026, 11, 20)))       # long past
    def test_limits_and_amounts_are_not_events(self):
        for text in ("Please confirm by Wednesday", "à confirmer avant le 3 décembre", "Le budget de 85 k€ inclut-il le mobilier ?", "Plan v3 sent"):
            self.assertIsNone(self.day(text), text)
    def test_asking(self):
        for text in ("Le budget inclut-il le mobilier ?", "Merci de confirmer.", "Please send it.", "Price by Wednesday."): self.assertTrue(s.asks(text), text)
        for text in ("The plan is in the folder.", "Visit on December 2."): self.assertFalse(s.asks(text), text)

class Reading(unittest.TestCase):
    def test_bounded_and_without_junk(self):
        out = s.read([7, {"subject": "no id"}] + [mail(n, "x" * 5000, "y" * 5000) for n in range(20)], "French", TODAY)
        self.assertEqual(len(out), s.MAX_EMAILS); self.assertLess(len(out[0]["told"]), 600)
        self.assertEqual(s.read("x", "French", TODAY), [])
    def test_a_sentence_with_a_made_up_date_goes(self):
        told = "From: M. Leroy\nSubject: Counter\n\nnext Tuesday at 9h, 2 450 EUR"
        self.assertEqual(s.grounded("M. Leroy livre le 29 novembre à 9h. Le devis est de 2,450 EUR.", told), "Le devis est de 2,450 EUR.")
        self.assertEqual(s.grounded("Due in 12 days.", told), "")
    def test_long_answers_end_on_a_sentence(self):
        self.assertTrue(s.tidy("A sentence. " * 100).endswith("A sentence."))
        self.assertEqual(s.tidy("  Two\n **lines**. "), "Two lines.")

class Requests(unittest.TestCase):
    def setUp(self):
        s._pages.clear(); s._texts.clear(); self.calls = []; self.go = threading.Event(); self.real = ai_drafts._chat
        def fake(system, told, schema, timeout=150):
            self.calls.append((system, told)); self.go.wait(5); return {"summary": told.split("Subject: ")[1].split("\n")[0] + "."}
        ai_drafts._chat = fake
    def tearDown(self): self.go.set(); ai_drafts._chat = self.real
    def finish(self, uid="alice"):
        self.go.set()
        for _ in range(200):
            now = s.current(uid, P["slug"])
            if now["state"] != "writing": return now
            time.sleep(0.01)
        self.fail("still writing")
    def test_one_sentence_per_email_then_kept(self):
        self.assertEqual(s.request("alice", P, BODY)["state"], "writing")
        self.assertEqual(s.request("alice", P, BODY)["state"], "writing")
        done = self.finish()
        self.assertEqual([(i["id"], i["text"]) for i in done["items"]], [("m1", "Window."), ("m2", "Door.")])
        self.assertEqual(s.request("alice", P, BODY)["state"], "ready")
        self.assertEqual(len(self.calls), 2); self.assertIn("Write in French", self.calls[0][0])
        self.assertTrue(self.calls[0][1].endswith("(Your answer, in French:)"))
    def test_only_a_new_email_is_written_and_refresh_redoes_all(self):
        s.request("alice", P, BODY); self.finish(); self.go.clear()
        more = {**BODY, "emails": [mail(3, "Roof")] + BODY["emails"]}
        answer = s.request("alice", P, more)
        self.assertEqual([i["id"] for i in answer["items"]], ["m1", "m2"])      # the old ones are there meanwhile
        self.assertEqual(self.finish()["items"][0]["text"], "Roof."); self.assertEqual(len(self.calls), 3)
        s.request("alice", P, {**more, "refresh": True}); self.finish(); self.assertEqual(len(self.calls), 6)
    def test_each_person_has_their_own(self):
        s.request("alice", P, BODY); self.finish()
        self.assertEqual(s.current("bob", P["slug"])["state"], "none")
    def test_empty_and_busy(self):
        self.assertEqual(s.request("alice", P, {})["state"], "empty")
        for n in range(s.MAX_PENDING): s.request(f"u{n}", P, BODY)
        self.assertEqual(s.request("late", P, BODY)["state"], "busy")
    def test_a_model_that_fails_is_asked_again_later(self):
        def broken(*a, **k): raise OSError("down")
        fake, ai_drafts._chat = ai_drafts._chat, broken
        s.request("alice", P, BODY)
        self.assertEqual(self.finish()["state"], "failed")
        ai_drafts._chat = fake
        s.request("alice", P, BODY); self.assertEqual(self.finish()["state"], "ready")

if __name__ == "__main__": unittest.main()
