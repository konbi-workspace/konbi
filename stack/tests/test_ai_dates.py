"""Unit tests of the date and time words behind AI drafts (ai_dates.py):
  docker compose run --rm --no-deps -T -v "$PWD/tests:/tests:ro" sftpgo-hooks python3 /tests/test_ai_dates.py"""
import datetime as dt, sys, unittest
sys.path.insert(0, "/app")
import ai_dates, ai_drafts, ai_events

TODAY = dt.date(2026, 11, 27)      # a Friday

class Times(unittest.TestCase):
    def time(self, words): return ai_dates.resolve(f"tomorrow {words}", TODAY)[1]
    def test_afternoon(self):
        for words in ("at 3:15 pm", "at 3:15pm", "at 3.15 p.m.", "3:15 PM"): self.assertEqual(self.time(words), "15:15", words)
        self.assertEqual(self.time("at 3 pm"), "15:00")
        self.assertEqual((self.time("12:00 pm"), self.time("12:30 am"), self.time("at 9am")), ("12:00", "00:30", "09:00"))
    def test_24_hours(self):
        self.assertEqual((self.time("à 14h"), self.time("à 9h30"), self.time("at 15:45")), ("14:00", "09:30", "15:45"))
        self.assertIsNone(self.time("avec 2 amis"))
    def test_found_in_the_email_when_the_model_quotes_nothing(self):
        got, words = ai_events._find_when("See you on Tuesday at 3:15 pm, 4 High Street.", TODAY)
        self.assertEqual((got[0].isoformat(), got[1]), ("2026-12-01", "15:15"), words)

class Titles(unittest.TestCase):
    def test_null_is_no_title(self):
        self.assertEqual((ai_drafts.clean_title("null"), ai_drafts.clean_title(None), ai_drafts.clean_title(" Call  Ana ")), ("", "", "Call Ana"))

    def test_haste_the_email_never_said_is_dropped(self):
        drop = ai_drafts.without_added_haste
        self.assertEqual(drop("Pay the invoice immediately", "due December 15"), "Pay the invoice")
        self.assertEqual(drop("Payez immédiatement la facture", "avant le 15"), "Payez la facture")
        self.assertEqual(drop("Call immediately", "please call IMMEDIATELY"), "Call immediately")

if __name__ == "__main__": unittest.main()
