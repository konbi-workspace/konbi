"""booking-service: slots, the public flow and the plugin's requests, against a fake calendar.
python3 tests/test_booking.py"""
import os, sys, tempfile, types, unittest
from datetime import datetime, timedelta, timezone

os.environ.update(STATE_DIR=tempfile.mkdtemp(), MEET_URL="https://meet.test", MEET_JWT_SECRET="m" * 40,
                  BOOKING_PUBLIC_URL="https://mail.test/rdv", BOOKING_PROVISION_SECRET="s" * 40)
sys.path.insert(0, os.path.join(os.path.dirname(os.path.abspath(__file__)), "..", "booking-service"))
if "ldap3" not in sys.modules:                       # not needed here
    fake = types.ModuleType("ldap3"); fake.Server = fake.Connection = fake.SUBTREE = None
    conv = types.ModuleType("ldap3.utils.conv"); conv.escape_filter_chars = str
    sys.modules.update({"ldap3": fake, "ldap3.utils": types.ModuleType("ldap3.utils"), "ldap3.utils.conv": conv})
import booking, directory, mail, pages, server, slots, store

UTC = timezone.utc
NOW = datetime(2027, 1, 4, 6, 0, tzinfo=UTC)          # a Monday, 07:00 in Paris
KIND = {"title": "Point", "minutes": 60, "days": [0, 1], "hours": [["09:00", "12:00"]], "meeting": True}
PERSON = directory.Person("lea", "lea@test.example", "Léa <Martin>")

class Fake:
    def __init__(self): self.taken, self.events, self.n = [], {}, 0
    def busy(self, start, end): return self.taken
    def add(self, event): self.n += 1; self.events[str(self.n)] = event; return str(self.n)
    def remove(self, ident): self.events.pop(ident, None)

class Slots(unittest.TestCase):
    def test_hours_notice_and_busy(self):
        kind = slots.clean_type(KIND, set())
        starts = slots.candidates(kind, "Europe/Paris", NOW)
        self.assertEqual(starts[0], datetime(2027, 1, 4, 10, 0, tzinfo=UTC))     # 11:00 Paris: four hours' notice
        self.assertTrue(all(s.weekday() in (0, 1) for s in starts))
        busy = [(datetime(2027, 1, 5, 8, 30, tzinfo=UTC), datetime(2027, 1, 5, 9, 0, tzinfo=UTC))]
        day = [s.hour for s in slots.free(starts, 60, busy) if s.day == 5]
        self.assertEqual(day, [9, 10])                                           # 09:00 Paris touches the busy half hour

    def test_clock_change(self):
        kind = slots.clean_type({**KIND, "days": [6], "hours": [["02:00", "04:00"]]}, set())
        starts = slots.candidates(kind, "Europe/Paris", datetime(2027, 3, 27, 0, 0, tzinfo=UTC))
        self.assertEqual([s.hour for s in starts if s.day == 28], [1])           # 02:00 doesn't exist that day

    def test_refused_types(self):
        for bad in ({**KIND, "title": " "}, {**KIND, "minutes": 7}, {**KIND, "days": []}, {**KIND, "hours": [["12:00", "09:00"]]}, {**KIND, "hours": []}):
            with self.assertRaises(slots.Bad): slots.clean_type(bad, set())

class Flow(unittest.TestCase):
    def setUp(self):
        try: os.remove(store.PATH)
        except FileNotFoundError: pass
        self.calendar, self.sent = Fake(), []
        booking.calendar_of = lambda address: self.calendar
        mail.send = lambda *args: self.sent.append(args)
        booking.save_types(PERSON, [KIND])
        booking.owner(PERSON, {"lang": "fr", "zone": "Europe/Paris"})
        self.entry = booking.owner(PERSON)
        self.kind = self.entry["types"][0]
        self.at = str(int(booking.offered(self.entry, self.kind, NOW)[0].timestamp()))

    def take(self, email="guest@example.org", at=None, name="Guest", note="hello"):
        return booking.take("lea", self.entry, self.kind, at or self.at, name, email, note, "en", NOW)

    def test_take_join_and_cancel(self):
        booked = self.take()
        event = self.calendar.events[booked["event"]]
        self.assertEqual((event["start"], event["timeZone"], event["duration"]), ("2027-01-04T11:00:00", "Europe/Paris", "PT60M"))
        self.assertIn(booked["room"], event["virtualLocations"]["v"]["uri"])
        (to_guest, _, text, ics, *_), (to_owner, subject, *_) = self.sent
        self.assertEqual((to_guest, to_owner), ("guest@example.org", "lea@test.example"))
        self.assertIn(booked["token"], text)
        self.assertNotIn("hello", text)                                  # nothing typed goes back to the address typed
        self.assertNotIn("Guest", text + ics)
        self.assertIn("Nouveau rendez-vous", subject)
        self.assertIn("jwt=", booking.join(PERSON, booked["token"])["url"])
        self.assertEqual(len(booking.view(PERSON, NOW)["bookings"]), 1)
        with self.assertRaises(booking.Refused): booking.cancel(booked["token"], uid="someone")
        booking.cancel(booked["token"])
        self.assertEqual((self.calendar.events, booking.view(PERSON, NOW)["bookings"]), ({}, []))
        self.assertIn("METHOD:CANCEL", self.sent[-1][3])

    def test_refusals(self):
        start = datetime.fromtimestamp(int(self.at), UTC)
        self.calendar.taken = [(start, start + timedelta(hours=1))]
        for kwargs, code in (({}, "taken"), ({"email": "no"}, "email"), ({"email": "a@b.fr\nBcc: x@y.fr"}, "email"), ({"name": " "}, "name")):
            with self.assertRaises(booking.Refused) as refused: self.take(**kwargs)
            self.assertEqual(refused.exception.code, code)
        self.calendar.taken = []
        for start in booking.offered(self.entry, self.kind, NOW)[:booking.PER_GUEST]: self.take(at=str(int(start.timestamp())))
        with self.assertRaises(booking.Refused) as refused: self.take(at=self.at)
        self.assertEqual(refused.exception.code, "limit")

    def test_pages_escape(self):
        html = pages.form("fr", self.entry["handle"], self.entry, self.kind, datetime.fromtimestamp(int(self.at), UTC), {"name": '"><script>'})
        self.assertNotIn("<script", html)
        self.assertNotIn("<Martin>", html)

    def test_ics(self):
        now = datetime(2027, 1, 4, tzinfo=UTC)
        text = mail.ics("u", now, now, "a;b,c\\d\ne" + "é" * 80, "", now=now)
        self.assertIn("SUMMARY:a\\;b\\,c\\\\d\\ne", text)
        self.assertTrue(all(len(line.encode()) <= 75 for line in text.split("\r\n")))

    def test_link_and_keys(self):
        old = self.entry["handle"]
        self.assertTrue(booking.public(old))
        booking.renew(PERSON)
        self.assertIsNone(booking.public(old))
        self.assertNotEqual(server.key_of("lea"), server.key_of("leo"))
        limit = server.Limit(2, 60)
        self.assertEqual([limit.allows("a", 1), limit.allows("a", 2), limit.allows("a", 3), limit.allows("a", 100)], [True, True, False, True])

if __name__ == "__main__": unittest.main()
