"""The keys Chat's account service gives the webmail (chat-service/server.py)."""
import hashlib, hmac, json, os, sys, time, types, unittest
from unittest import mock

SECRET = "s" * 32

def load():
    """server.py with every neighbour replaced: no Chatto, no directory, no Memos."""
    stubs = {name: types.ModuleType(name) for name in ("accounts", "chatto", "directory", "meet", "memos", "signals", "tagged")}
    stubs["accounts"].log = lambda message: None
    stubs["accounts"].issue_api = lambda uid: f"api-{uid}"
    stubs["accounts"].issue_tickets_key = lambda uid: f"tickets-{uid}"
    stubs["accounts"].issue_tag_key = lambda uid: f"tagged-{uid}"
    stubs["chatto"].URL = "http://chatto"
    stubs["chatto"].Error = type("Error", (Exception,), {})
    stubs["chatto"].parse = json.loads
    stubs["directory"].signed_in = lambda name: "ada"
    stubs["memos"].URL = "http://memos"
    stubs["memos"].issue = lambda uid, name="chat": f"{name}-{uid}"
    with mock.patch.dict(sys.modules, stubs), mock.patch.dict(os.environ, {"PROVISION_SECRET": SECRET}):
        sys.path.insert(0, os.path.join(os.path.dirname(__file__), "..", "chat-service"))
        sys.modules.pop("server", None)
        import server
    return server

class Keys(unittest.TestCase):
    def ask(self, plugin, credential):
        server, sent = load(), []
        body = json.dumps({"pluginId": plugin, "credentialId": credential, "username": "ada", "ts": time.time()}).encode()
        signature = hmac.new(SECRET.encode(), body, hashlib.sha256).hexdigest()
        handler = types.SimpleNamespace(path="/provision", headers={"X-Provision-Signature": signature},
                                        send=lambda code, answer: sent.append((code, answer)))
        server.Provision.answer(handler, body)
        return sent[0]

    def test_every_key_is_issued_with_its_origin(self):
        for plugin, credential, secret, origin in (
                ("chat", "api", "api-ada", "http://chatto"),
                ("chat", "tickets", "tickets-ada", "http://chat-service:8005"),
                ("chat", "memos", "chat-ada", "http://memos"),
                ("news", "memos", "feed-ada", "http://memos"),
                ("photos", "memos", "photos-ada", "http://memos")):
            with self.subTest(plugin=plugin, credential=credential):
                self.assertEqual(self.ask(plugin, credential),
                                 (200, {"secret": secret, "origin": origin, "username": "ada"}))

    def test_an_unknown_key_is_refused(self):
        self.assertEqual(self.ask("chat", "nothing")[0], 404)

if __name__ == "__main__":
    unittest.main()
