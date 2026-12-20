"""Which Chat notifications ring a closed device (chat-service/signals.py)."""
import os, sys, types, unittest
sys.path.insert(0, os.path.join(os.path.dirname(__file__), "..", "chat-service"))
for name in ("accounts", "chatto", "directory"): sys.modules.setdefault(name, types.ModuleType(name))
import signals

def note(i, unread=True, kind="directMessageReceived"): return {"id": i, "unread": unread, "signal": {kind: {}}}

class Watching(unittest.TestCase):
    def setUp(self):
        self.watch = signals.Watch()
        self.assertFalse(self.watch.due([note("old")], 0))

    def test_rings_once_when_still_unread_a_pass_later(self):
        now = [note("a"), note("old")]
        self.assertFalse(self.watch.due(now, 100))
        self.assertTrue(self.watch.due(now, 108))
        self.assertFalse(self.watch.due(now, 200))

    def test_read_on_an_open_screen_rings_nowhere(self):
        self.assertFalse(self.watch.due([note("a")], 100))
        self.assertFalse(self.watch.due([note("a", unread=False)], 108))
        self.assertFalse(self.watch.due([note("a", unread=False)], 116))

    def test_reactions_and_followed_threads_stay_in_the_app(self):
        now = [note("r", kind="reactionReceived"), note("t", kind="followedThreadActivity")]
        self.assertFalse(self.watch.due(now, 100))
        self.assertFalse(self.watch.due(now, 108))

    def test_signals_are_spaced_and_none_is_lost(self):
        self.watch.due([note("a")], 100); self.assertTrue(self.watch.due([note("a")], 108))
        both = [note("b"), note("a")]
        self.assertFalse(self.watch.due(both, 116))
        self.assertFalse(self.watch.due(both, 124))
        self.assertTrue(self.watch.due(both, 134))

class Saying(unittest.TestCase):
    ROOM = {"id": "R1", "name": "général"}

    def listed(self, kind, **ref):
        return [{"id": "1", "unread": True, "actor": {"displayName": "Ada"},
                 "signal": {kind: {"message": {"room": self.ROOM, "eventId": "E1", **ref}}}}, note("2")]

    def test_a_direct_message(self):
        said = signals.describe(self.listed("directMessageReceived"), lambda room, event: "Lunch?\n  Today")
        self.assertEqual(said, {"title": "Ada", "body": "Lunch? Today", "path": "r/R1/m/E1", "room": "R1", "more": 1})

    def test_a_mention_in_a_thread_names_the_room_and_is_cut(self):
        said = signals.describe(self.listed("directMentionReceived", threadRootEventId="T1"), lambda *a: "x" * 500)
        self.assertEqual((said["title"], said["path"], len(said["body"])), ("Ada · #général", "r/R1/t/T1/m/E1", signals.TEXT))

    def test_nothing_unread(self):
        self.assertEqual(signals.describe([note("1", unread=False)], None), {})

if __name__ == "__main__": unittest.main()
