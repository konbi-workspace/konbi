"""Unit tests of chat-relay's helpers, no stack needed beyond the image:
  docker compose run --rm --no-deps -T -v "$PWD/tests:/tests:ro" chat-relay python3 /tests/test_chat_relay.py"""
import sys, unittest
sys.path.insert(0, "/app")
import relay

class Frames(unittest.TestCase):
    def test_the_token_is_appended_as_field_2_so_it_wins(self):
        browser = b"\x08\x04\x12\x03own\x20\x02"             # protocol 4, a token of its own, snapshot
        out = relay.with_token(browser, "t" * 200)
        self.assertEqual(out, browser + b"\x12\xc8\x01" + b"t" * 200)
    def test_only_close_codes_a_server_may_send_are_passed_on(self):
        self.assertEqual([c for c in (None, 999, 1000, 1005, 1006, 1008, 1013, 1015, 3000, 4999, 5000) if relay._passable(c)],
                         [1000, 1008, 1013, 3000, 4999])

if __name__ == "__main__":
    unittest.main()
