"""vpn-service's rules, with a WG Portal and a directory that only pretend.
Usage: python3 -I tests/test_vpn_service.py"""
import hashlib, hmac, json, os, sys, tempfile, threading, time, unittest, urllib.error, urllib.request
from http.server import ThreadingHTTPServer
sys.path.insert(0, os.path.join(os.path.dirname(os.path.abspath(__file__)), "..", "vpn-service"))
import service as vs

SECRET = b"s" * 40

class FakePortal(vs.Portal):
    def __init__(self):
        self.peers, self.users, self.n, self.interface, self.calls = [], {"ada", "bo"}, 0, None, []
    def devices(self, person): return [p for p in self.peers if p["UserIdentifier"] == person]
    def everyone(self): return list(self.peers)
    def metrics(self, person): return {p["Identifier"]: {"LastHandshake": "0001-01-01T00:00:00Z"} for p in self.devices(person)}
    def known(self, person): return person in self.users and {"Identifier": person}
    def add(self, person, name):
        self.n += 1
        self.peers.append({"Identifier": f"key+{self.n}/=", "UserIdentifier": person, "DisplayName": name, "Addresses": [f"10.13.13.{self.n + 1}/32"]})
        return self.peers[-1]
    def delete(self, identifier): self.peers = [p for p in self.peers if p["Identifier"] != identifier]
    def config(self, identifier): return f"PrivateKey = of {identifier}"
    def qr(self, identifier): return b"png"
    def call(self, method, path, body=None, **kw):
        self.calls.append((method, path))
        if path == "/interface/all": return [self.interface] if self.interface else []
        if path == "/interface/prepare": return {"Identifier": "wg9", "PrivateKey": "k", "TotalPeers": 0}
        self.interface = dict(body)

class FakeAdGuard:
    def __init__(self): self.unfiltered, self.rules, self.down = {}, [], False
    def set_unfiltered(self, wanted):
        if self.down: raise RuntimeError("down")
        self.unfiltered = wanted
    def counts(self):
        if self.down: raise RuntimeError("down")
        return {"queries": 10, "blocked": 3}
    def allowed(self): return list(self.rules)
    def allow(self, domains): self.rules = sorted(set(domains))

class FakeDirectory:
    people = {"ada": {"admin": True}, "bo": {"admin": False}, "new": {"admin": False}}
    def member(self, person): return self.people.get(person)
    def by_mail(self, address): return address.split("@")[0]

class Test(unittest.TestCase):
    def setUp(self):
        self.tmp = tempfile.TemporaryDirectory()
        self.portal = FakePortal()
        self.adguard = FakeAdGuard()
        self.vpn = vs.Vpn(self.portal, vs.State(os.path.join(self.tmp.name, "vpn.json")), FakeDirectory(), self.adguard)
        self.servers = []
        for handler in (vs.api_handler(self.vpn), vs.provision_handler(self.vpn, SECRET, "http://vpn-service:8000")):
            handler.log_message = lambda *a: None
            s = ThreadingHTTPServer(("127.0.0.1", 0), handler)
            threading.Thread(target=s.serve_forever, daemon=True).start()
            self.servers.append(s)

    def tearDown(self):
        for s in self.servers: s.shutdown(); s.server_close()
        self.tmp.cleanup()

    def req(self, server, method, path, body=None, headers={}):
        url = f"http://127.0.0.1:{self.servers[server].server_port}{path}"
        try:
            with urllib.request.urlopen(urllib.request.Request(url, data=body, method=method, headers=headers), timeout=10) as r:
                return r.status, json.load(r)
        except urllib.error.HTTPError as e:
            return e.code, json.load(e)

    def provision(self, username, secret=SECRET, age=0, kind="vpn"):
        body = json.dumps({"pluginId": kind, "credentialId": "service", "username": username, "ts": time.time() - age}).encode()
        return self.req(1, "POST", "/provision", body, {"X-Provision-Signature": hmac.new(secret, body, hashlib.sha256).hexdigest()})

    def api(self, key, method, path, body=None):
        return self.req(0, method, path, None if body is None else json.dumps(body).encode(), {"Authorization": "Bearer " + key})

    def key(self, person): return self.provision(person)[1]["secret"]

    def test_keys_only_for_signed_fresh_requests_about_members(self):
        self.assertEqual(self.provision("ada", secret=b"x" * 40)[0], 401)
        self.assertEqual(self.provision("ada", age=600)[0], 401)
        self.assertEqual(self.provision("ada", kind="vault")[0], 404)
        self.assertEqual(self.provision("eve")[0], 403)
        self.assertEqual(self.provision("ada@example.test")[1]["username"], "ada")
        self.assertEqual(self.api("nothing", "GET", "/me")[0], 401)

    def test_a_person_has_their_own_devices_only(self):
        ada, bo = self.key("ada"), self.key("bo")
        made = self.api(ada, "POST", "/devices", {"name": "Phone"})[1]
        self.assertEqual(made["config"], "PrivateKey = of key+1/=")
        self.assertEqual([d["name"] for d in self.api(ada, "GET", "/me")[1]["devices"]], ["Phone"])
        self.assertIsNone(self.api(ada, "GET", "/me")[1]["devices"][0]["lastSeen"])
        self.assertEqual(self.api(bo, "GET", "/me")[1]["devices"], [])
        self.assertEqual(self.api(bo, "GET", "/devices/" + made["id"])[0], 404)
        self.assertEqual(self.api(bo, "DELETE", "/devices/" + made["id"])[0], 404)
        self.assertEqual(self.api(bo, "GET", "/all")[0], 403)
        self.assertEqual(len(self.portal.peers), 1)

    def test_administrators_see_and_remove_but_do_not_read_keys(self):
        made = self.api(self.key("bo"), "POST", "/devices", {"name": "Laptop"})[1]
        ada = self.key("ada")
        self.assertEqual([d["owner"] for d in self.api(ada, "GET", "/all")[1]["devices"]], ["bo"])
        self.assertEqual(self.api(ada, "GET", "/devices/" + made["id"])[0], 404)
        self.assertEqual(self.api(ada, "DELETE", "/devices/" + made["id"])[0], 200)
        self.assertEqual(self.portal.peers, [])

    def test_names_and_limits(self):
        ada = self.key("ada")
        self.api(ada, "POST", "/devices", {"name": "a\nPostUp = id"})
        self.assertNotIn("\n", self.portal.peers[0]["DisplayName"])
        for name in ("", "x" * 41, 3, "\n"):
            self.assertEqual(self.api(ada, "POST", "/devices", {"name": name})[0], 400, name)
        self.assertEqual(self.api(ada, "POST", "/devices", {"name": "aPostUp = id"})[1], {"error": "name taken"})
        for i in range(vs.MAX_DEVICES - 1): self.assertEqual(self.api(ada, "POST", "/devices", {"name": f"d{i}"})[0], 200)
        self.assertEqual(self.api(ada, "POST", "/devices", {"name": "one more"})[1], {"error": "too many devices"})
        self.assertEqual(self.api(self.key("new"), "POST", "/devices", {"name": "x"})[1], {"error": "not ready yet"})

    def test_each_person_chooses_ad_blocking_for_their_devices(self):
        ada, bo = self.key("ada"), self.key("bo")
        self.api(ada, "POST", "/devices", {"name": "Phone"})
        self.assertEqual(self.api(bo, "GET", "/me")[1]["adblock"], {"on": True, "queries": 10, "blocked": 3})
        self.assertEqual(self.api(bo, "PUT", "/adblock", {"on": False})[0], 200)
        self.assertEqual(self.adguard.unfiltered, {})                       # no device yet
        made = self.api(bo, "POST", "/devices", {"name": "Laptop"})[1]
        self.assertEqual(self.adguard.unfiltered, {"bo": ["10.13.13.3"]})
        self.assertFalse(self.api(bo, "GET", "/me")[1]["adblock"]["on"])
        self.assertTrue(self.api(ada, "GET", "/me")[1]["adblock"]["on"])
        self.api(bo, "DELETE", "/devices/" + made["id"])
        self.assertEqual(self.adguard.unfiltered, {})
        self.assertEqual(self.api(bo, "PUT", "/adblock", {"on": "no"})[0], 400)

    def test_administrators_keep_the_sites_never_blocked(self):
        ada, bo = self.key("ada"), self.key("bo")
        self.assertEqual(self.api(bo, "POST", "/allowed", {"domain": "example.org"})[0], 403)
        self.assertEqual(self.api(ada, "POST", "/allowed", {"domain": " https://Shop.Example.org/cart "})[0], 200)
        self.assertEqual(self.api(ada, "GET", "/me")[1]["adblock"]["allowed"], ["shop.example.org"])
        self.assertNotIn("allowed", self.api(bo, "GET", "/me")[1]["adblock"])
        for bad in ("a b", "x^$important", "localhost", "||ads.example.org^", 3):
            self.assertEqual(self.api(ada, "POST", "/allowed", {"domain": bad})[0], 400, bad)
        self.assertEqual(self.api(ada, "DELETE", "/allowed/shop.example.org")[0], 200)
        self.assertEqual(self.adguard.rules, [])

    def test_devices_still_work_without_adguard(self):
        ada = self.key("ada")
        self.adguard.down = True
        self.assertEqual(self.api(ada, "POST", "/devices", {"name": "Phone"})[0], 200)
        self.assertIsNone(self.api(ada, "GET", "/me")[1]["adblock"])

    def test_whoever_left_is_refused(self):
        bo = self.key("bo")
        self.vpn.directory = type("Left", (FakeDirectory,), {"people": {}})()
        self.vpn.cache.clear()
        self.assertEqual(self.api(bo, "GET", "/me")[0], 403)

    def test_the_interface_is_made_once_then_kept_up_to_date(self):
        self.portal.ensure_interface("mail.example.test:51820")
        self.assertEqual((self.portal.interface["Identifier"], self.portal.interface["PeerDefAllowedIPs"]), ("wg0", ["0.0.0.0/0", "::/0"]))
        self.assertEqual(self.portal.interface["PeerDefDns"], ["10.13.13.1"])
        self.assertNotIn("TotalPeers", self.portal.interface)
        self.portal.calls.clear()
        self.portal.ensure_interface("mail.example.test:51820")
        self.assertEqual(self.portal.calls, [("GET", "/interface/all")])
        self.portal.ensure_interface("other.example.test:51820")
        self.assertEqual(self.portal.calls[-1], ("PUT", "/interface/by-id/wg0"))

if __name__ == "__main__":
    unittest.main()
