"""vault-service's rules, with a Vaultwarden and a directory that only pretend.
Usage: python3 -I tests/test_vault_service.py"""
import base64, json, os, sys, tempfile, threading, unittest, urllib.error, urllib.request
from http.server import ThreadingHTTPServer
sys.path.insert(0, os.path.join(os.path.dirname(os.path.abspath(__file__)), "..", "vault-service"))
import service as vs

AID = {"ada": "11111111-1111-1111-1111-111111111111", "bo": "22222222-2222-2222-2222-222222222222"}
ITEM = "33333333-3333-3333-3333-333333333333"

def token(sub): return "x." + base64.urlsafe_b64encode(json.dumps({"sub": sub}).encode()).decode().rstrip("=") + ".y"

def registration(email, **kdf):
    kdf = {"kdf": 0, "kdfIterations": 600000, "kdfMemory": None, "kdfParallelism": None, **kdf}
    return {"email": email, "masterPasswordAuthentication": {"kdf": kdf, "salt": email, "masterPasswordAuthenticationHash": "h"},
            "masterPasswordUnlock": {"kdf": dict(kdf), "salt": email, "masterKeyWrappedUserKey": "k"},
            "userAsymmetricKeys": {"publicKey": "p", "encryptedPrivateKey": "e"}}

class FakeVaultwarden:
    def __init__(self): self.accounts, self.sent, self.fail, self.answer = {}, [], False, (200, b"{}")
    def add(self, email, aid, status=0, enabled=True):
        self.accounts[aid] = {"id": aid, "email": email, "_status": status, "userEnabled": enabled}
    def by_mail(self, m): return next((dict(a) for a in self.accounts.values() if a["email"] == m), None)
    def by_id(self, i): return dict(self.accounts[i]) if i in self.accounts else None
    def users(self): return [dict(a) for a in self.accounts.values()]
    def invite(self, m): assert not self.by_mail(m); self.add(m, AID.get(m.split("@")[0], ITEM), status=1)
    def delete(self, i): del self.accounts[i]
    def disable(self, i): self.accounts[i]["userEnabled"] = False
    def enable(self, i): self.accounts[i]["userEnabled"] = True
    def register(self, who, email, name, body):
        if self.fail: raise RuntimeError("registration: 400")
        next(a for a in self.accounts.values() if a["email"] == email)["_status"] = 0
    def request(self, method, path, body=None, headers=None, who="service"):
        self.sent.append((method, path, body, headers, who))
        return self.answer[0], {"Content-Type": "application/json"}, self.answer[1]

class FakeDirectory:
    def __init__(self): self.people = {"ada": ("Ada@Example.org", "Ada"), "bo": ("bo@example.org", "Bo")}
    def member(self, p): return self.people.get(p)
    def members(self): return {p: v[0] for p, v in self.people.items()}
    def names(self): return {p: v[1] for p, v in self.people.items()}

class Case(unittest.TestCase):
    def setUp(self):
        self.vw, self.dir = FakeVaultwarden(), FakeDirectory()
        self.state = vs.State(os.path.join(tempfile.mkdtemp(), "vault.json"))
        self.vault = vs.Vault(self.vw, self.state, self.dir)

    def code(self, fn, *a):
        with self.assertRaises(vs.Refused) as c: fn(*a)
        return c.exception.code

    def ready(self, *people):
        for p in people: self.vw.add(f"{p}@example.org", AID[p])

    def call(self, person, method, path, query="", body=b"", **headers):
        return self.vault.forward(person, method, path, query, {k.replace("_", "-"): v for k, v in headers.items()}, body)

    def session(self, who): return {"X_Vault_Token": "Bearer " + token(AID[who])}

class Accounts(Case):
    def test_creates_for_the_callers_address_only(self):
        self.assertEqual(self.vault.me("ada")["state"], "none")
        self.assertEqual(self.code(self.vault.register, "ada", registration("bo@example.org")), 403)
        self.assertEqual(self.vault.register("ada", registration("ada@example.org"))["state"], "ready")
        self.assertEqual(self.state.account("ada"), AID["ada"])
        self.assertEqual(self.code(self.vault.register, "ada", registration("ada@example.org")), 409)

    def test_refuses_weak_or_odd_registrations(self):
        for bad in (registration("ada@example.org", kdfIterations=5000), registration("ada@example.org", kdf=1, kdfIterations=1, kdfMemory=19, kdfParallelism=1),
                    registration("ada@example.org", kdf=7), {**registration("ada@example.org"), "organizationUserId": "x"}, {}, None):
            self.assertEqual(self.code(self.vault.register, "ada", bad), 400)
        self.assertEqual(self.vw.accounts, {})

    def test_a_failed_creation_leaves_nothing_and_a_half_made_one_recovers(self):
        self.vw.fail = True
        with self.assertRaises(RuntimeError): self.vault.register("ada", registration("ada@example.org"))
        self.assertEqual(self.vw.accounts, {})
        self.vw.fail = False
        self.vw.add("ada@example.org", ITEM, status=1)
        self.assertEqual(self.vault.register("ada", registration("ada@example.org"))["state"], "ready")
        self.assertNotIn(ITEM, self.vw.accounts)

    def test_strangers_and_other_peoples_accounts(self):
        self.assertEqual(self.code(self.vault.me, "eve"), 403)
        self.ready("ada"); self.vault.me("ada")
        self.dir.people["bo"] = ("ada@example.org", "Bo")          # the address now names someone else
        self.assertEqual(self.code(self.vault.me, "bo"), 403)

    def test_keeps_the_account_through_an_address_change(self):
        self.ready("ada"); self.vault.me("ada")
        self.dir.people["ada"] = ("countess@example.org", "Ada"); self.vault.cache.clear()
        self.assertEqual(self.vault.me("ada"), {"state": "ready", "email": "ada@example.org", "id": AID["ada"]})

    def test_a_deleted_account_can_be_made_again(self):
        self.ready("ada"); self.vault.me("ada"); self.vw.delete(AID["ada"])
        self.assertEqual(self.vault.me("ada")["state"], "none")
        self.assertIsNone(self.state.account("ada"))

class Leavers(Case):
    def test_disables_and_enables_again(self):
        self.ready("ada", "bo"); self.vault.me("ada"); self.vault.me("bo")
        gone = self.dir.people.pop("bo")
        self.assertEqual(self.vault.check_leavers(), [("disabled", "bo")])
        self.assertFalse(self.vw.accounts[AID["bo"]]["userEnabled"])
        self.assertTrue(self.vw.accounts[AID["ada"]]["userEnabled"])
        self.assertEqual(self.vault.check_leavers(), [])
        self.dir.people["bo"] = gone
        self.assertEqual(self.vault.check_leavers(), [("enabled", "bo")])

    def test_leaves_an_administrators_disabling_alone(self):
        self.vw.add("ada@example.org", AID["ada"], enabled=False)
        self.assertEqual(self.vault.check_leavers(), [])
        self.assertEqual(self.vault.me("ada")["state"], "disabled")

    def test_an_empty_directory_disables_nobody(self):
        self.ready("ada"); self.dir.people.clear()
        self.assertEqual(self.vault.check_leavers(), [])
        self.assertTrue(self.vw.accounts[AID["ada"]]["userEnabled"])

class Sharing(Case):
    def test_one_address_may_create_a_shared_vault(self):
        self.assertFalse(self.vault.may_create("ada"))                     # nobody unless named
        self.vault.creator = "ada@example.org"
        self.assertTrue(self.vault.may_create("ada"))
        self.assertFalse(self.vault.may_create("bo"))

    def test_people_for_those_who_manage(self):
        self.ready("ada", "bo"); self.vault.me("ada"); self.vault.me("bo")
        self.assertEqual(self.code(self.vault.people, "ada"), 403)          # manages nothing
        self.vw.accounts[AID["ada"]]["organizations"] = [{"type": 2}]
        self.assertEqual(self.code(self.vault.people, "ada"), 403)          # a plain member
        self.vw.accounts[AID["ada"]]["organizations"] = [{"type": 0}]
        self.dir.people["cy"] = ("cy@example.org", "Cy")
        self.assertEqual({p["name"]: p["state"] for p in self.vault.people("ada")}, {"Ada": "ready", "Bo": "ready", "Cy": "none"})
        del self.dir.people["bo"]; self.vault.cache.clear(); self.vault.check_leavers()
        left = [p for p in self.vault.people("ada") if p["state"] == "left"]
        self.assertEqual([(p["email"], p["userId"]) for p in left], [("bo@example.org", AID["bo"])])

    def test_an_empty_directory_says_nobody_left(self):
        self.ready("ada"); self.vault.me("ada"); self.vault.creator = "ada@example.org"
        self.dir.members = lambda: {}
        self.assertEqual(self.code(self.vault.people, "ada"), 502)

    def test_shared_vault_routes_and_nothing_beside_them(self):
        o, m = ITEM, AID["bo"]
        for method, path, query in (("GET", f"/api/users/{m}/public-key", ""), ("POST", "/api/organizations", ""), ("DELETE", f"/api/organizations/{o}", ""),
                                    ("GET", f"/api/organizations/{o}/users", "includeCollections=true"), ("POST", f"/api/organizations/{o}/users/invite", ""),
                                    ("POST", f"/api/organizations/{o}/users/{m}/confirm", ""), ("PUT", f"/api/organizations/{o}/users/{m}", ""),
                                    ("DELETE", f"/api/organizations/{o}/users/{m}", ""), ("GET", f"/api/organizations/{o}/collections/details", ""),
                                    ("POST", f"/api/organizations/{o}/collections", ""), ("PUT", f"/api/organizations/{o}/collections/{m}", ""),
                                    ("DELETE", f"/api/organizations/{o}/collections/{m}", ""), ("POST", "/api/ciphers/create", ""),
                                    ("PUT", f"/api/ciphers/{ITEM}/share", ""), ("PUT", f"/api/ciphers/{ITEM}/collections_v2", "")):
            self.assertTrue(vs.api_route(method, path, query), (method, path))
        for method, path in (("PUT", f"/api/organizations/{o}"), ("GET", f"/api/organizations/{o}/export"), ("PUT", f"/api/organizations/{o}/policies/1"),
                             ("PUT", f"/api/organizations/{o}/users/{m}/recover-account"), ("POST", f"/api/organizations/{o}/api-key")):
            self.assertFalse(vs.api_route(method, path, ""), (method, path))

class AccountChanges(Case):
    def send(self, path, data): return self.call("ada", "POST", path, body=json.dumps(data).encode(), **self.session("ada"))

    def derivation(self, salt="ada@example.org", **kdf):
        kdf = {"kdf": 0, "kdfIterations": 600000, **kdf}
        return {"masterPasswordHash": "h", "authenticationData": {"salt": salt, "kdf": kdf, "masterPasswordAuthenticationHash": "n"},
                "unlockData": {"salt": salt, "kdf": dict(kdf), "masterKeyWrappedUserKey": "k"}}

    def test_a_new_master_password_keeps_the_derivation_strong_and_the_address(self):
        self.ready("ada")
        self.assertEqual(self.send("/api/accounts/kdf", self.derivation())[0], 200)
        self.assertEqual(self.code(self.send, "/api/accounts/kdf", self.derivation(kdfIterations=100000)), 400)
        self.assertEqual(self.code(self.send, "/api/accounts/kdf", self.derivation("bo@example.org")), 403)
        for bad in ({**self.derivation(), "key": "x"}, {}, [], {**self.derivation(), "unlockData": {"salt": "ada@example.org", "kdf": {"kdf": 0, "kdfIterations": 700000}}}):
            self.assertEqual(self.code(self.send, "/api/accounts/kdf", bad), 400)
        self.assertEqual(len(self.vw.sent), 1)

    def test_an_address_changes_only_to_the_directorys(self):
        self.ready("ada"); self.vault.me("ada")
        self.dir.people["ada"] = ("Countess@example.org", "Ada"); self.vault.cache.clear()
        first = {"masterPasswordHash": "h", "newEmail": "countess@example.org"}
        second = {**first, "newMasterPasswordHash": "n", "key": "k", "token": "0"}
        self.assertEqual(self.send("/api/accounts/email-token", first)[0], 200)
        self.assertEqual(self.send("/api/accounts/email", second)[0], 200)
        for path, data in (("/api/accounts/email-token", {**first, "newEmail": "bo@example.org"}), ("/api/accounts/email", {**second, "newEmail": "eve@example.org"})):
            self.assertEqual(self.code(self.send, path, data), 403)
        self.assertEqual(self.code(self.send, "/api/accounts/email", first), 400)
        self.assertEqual(len(self.vw.sent), 2)

    def test_only_the_offered_second_steps_sign_in(self):
        self.ready("ada")
        def sign_in(provider):
            form = f"grant_type=password&username=ada@example.org&password=h&two_factor_provider={provider}&two_factor_token=123456"
            return self.call("ada", "POST", "/identity/connect/token", body=form.encode())
        self.vw.answer = (400, b"{}")
        for provider in ("0", "5", "8"): self.assertEqual(sign_in(provider)[0], 400)
        for provider in ("1", "7", "x"): self.assertEqual(self.code(sign_in, provider), 403)
        for method, path in (("POST", "/api/accounts/password"), ("POST", "/api/two-factor/email"), ("PUT", "/api/two-factor/webauthn"), ("POST", "/api/accounts/security-stamp")):
            self.assertFalse(vs.api_route(method, path, ""), path)

class WhoIsSignedIn(Case):
    def test_an_address_is_looked_up_as_an_address(self):
        self.dir.people["ada"] = ("Countess@example.org", "Ada")
        self.dir.people["countess"] = ("other@example.org", "Another")
        self.assertEqual(self.vault.person_for("countess@example.org"), "ada")        # not the person named countess
        self.assertEqual(self.vault.person_for("Ada"), "ada")
        for unknown in ("ada@example.org", "countess@elsewhere.net", "@example.org", "x@y@z"):
            self.assertEqual(self.vault.person_for(unknown), "", unknown)

    def test_what_was_checked_is_what_is_sent(self):
        self.ready("ada")
        twice = b'{"masterPasswordHash":"h","newEmail":"eve@example.org","newEmail":"ada@example.org"}'
        self.assertEqual(self.call("ada", "POST", "/api/accounts/email-token", body=twice, **self.session("ada"))[0], 200)
        sent = self.vw.sent[-1]
        self.assertNotIn(b"eve@", str(sent).encode())

class Forwarding(Case):
    def test_only_listed_routes(self):
        self.ready("ada")
        for method, path, query in (("GET", "/admin", ""), ("GET", "/api/accounts/profile", ""), ("POST", "/api/accounts/register", ""),
                                    ("PUT", "/api/accounts", ""), ("GET", f"/attachments/{ITEM}/abc", ""), ("GET", f"/attachments/{ITEM}/abc", "token=a&x=1"),
                                    ("GET", f"/attachments/{ITEM}/../../x", "token=a"), ("GET", "/api/sync", "x=1"), ("DELETE", "/api/ciphers/../../admin", ""),
                                    ("PUT", f"/api/ciphers/{ITEM}/admin", ""), ("GET", "/api/ciphers", ""), ("POST", "/identity/accounts/register/finish", "")):
            self.assertEqual(self.code(self.call, "ada", method, path, query), 404, path)
        self.assertEqual(self.vw.sent, [])

    def test_needs_the_callers_own_session(self):
        self.ready("ada", "bo")
        self.assertEqual(self.code(self.call, "ada", "GET", "/api/sync"), 403)
        with self.assertRaises(vs.Refused): self.vault.forward("ada", "GET", "/api/sync", "", {"X-Vault-Token": "Bearer " + token(AID["bo"])}, b"")
        self.assertEqual(self.vw.sent, [])
        status, _, _ = self.vault.forward("ada", "GET", "/api/sync", "excludeDomains=true", {"X-Vault-Token": "Bearer " + token(AID["ada"])}, b"")
        method, path, _, headers, who = self.vw.sent[-1]
        self.assertEqual((status, path, who, headers["Authorization"]), (200, "/api/sync?excludeDomains=true", "ada", "Bearer " + token(AID["ada"])))
        self.assertNotIn("X-Vault-Token", headers)

    def test_sign_in_is_for_the_callers_address(self):
        self.ready("ada")
        form = lambda **k: "&".join(f"{a}={b}" for a, b in k.items()).encode()
        self.assertEqual(self.code(self.call, "ada", "POST", "/identity/connect/token", "", form(grant_type="password", username="bo%40example.org", password="h")), 403)
        self.assertEqual(self.code(self.call, "ada", "POST", "/identity/connect/token", "", form(grant_type="client_credentials", client_id="x")), 403)
        self.assertEqual(self.code(self.call, "ada", "POST", "/identity/connect/token", "", form(grant_type="password", username="ada%40example.org", extra="1")), 400)
        self.assertEqual(self.code(self.call, "ada", "POST", "/identity/connect/token", "", b"grant_type=password&username=ada%40example.org&username=bo%40example.org"), 400)
        self.assertEqual(self.code(self.call, "ada", "POST", "/identity/accounts/prelogin", "", b'{"email": "bo@example.org"}'), 403)
        self.vw.answer = (200, json.dumps({"access_token": token(AID["bo"])}).encode())
        self.assertEqual(self.code(self.call, "ada", "POST", "/identity/connect/token", "", form(grant_type="refresh_token", refresh_token="r")), 403)

    def test_a_401_never_leaves(self):
        self.ready("ada"); self.vw.answer = (401, b"{}")
        with self.assertRaises(vs.Refused) as c:
            self.vault.forward("ada", "GET", "/api/sync", "", {"X-Vault-Token": "Bearer " + token(AID["ada"])}, b"")
        self.assertEqual(c.exception.code, 403)

    def test_files_imports_and_deleting_ones_own_vault(self):
        self.ready("ada")
        session = {"X-Vault-Token": "Bearer " + token(AID["ada"])}
        for method, path, query in (("POST", "/api/ciphers/import", ""), ("POST", f"/api/ciphers/{ITEM}/attachment/v2", ""),
                                    ("POST", f"/api/ciphers/{ITEM}/attachment/0a1b", ""), ("GET", f"/api/ciphers/{ITEM}/attachment/0a1b", ""),
                                    ("DELETE", f"/api/ciphers/{ITEM}/attachment/0a1b", ""), ("GET", f"/attachments/{ITEM}/0a1b", "token=aa.bb-c_d"),
                                    ("DELETE", "/api/accounts", "")):
            self.assertEqual(self.vault.forward("ada", method, path, query, session, b"")[0], 200, path)
            self.assertEqual(self.code(self.call, "ada", method, path, query), 403, path)           # no session

    def test_only_files_and_imports_may_be_large(self):
        upload = f"/api/ciphers/{ITEM}/attachment/0a1b"
        self.assertEqual(vs.body_limit("POST", upload), vs.MAX_ATTACHMENT)
        self.assertEqual(vs.body_limit("POST", "/api/ciphers/import"), vs.MAX_IMPORT)
        for method, path in (("POST", "/api/ciphers"), ("PUT", upload), ("POST", f"/api/ciphers/{ITEM}/attachment/v2"), ("POST", "/register")):
            self.assertEqual(vs.body_limit(method, path), vs.MAX_BODY, path)

    def test_without_a_vault_nothing_is_forwarded(self):
        self.assertEqual(self.code(self.call, "ada", "GET", "/api/sync"), 403)

class Http(Case):
    def serve(self, handler):
        server = ThreadingHTTPServer(("127.0.0.1", 0), handler)
        threading.Thread(target=server.serve_forever, daemon=True).start()
        self.addCleanup(server.server_close); self.addCleanup(server.shutdown)
        return f"http://127.0.0.1:{server.server_address[1]}"

    def fetch(self, url, data=None, headers={}):
        try:
            with urllib.request.urlopen(urllib.request.Request(url, data=data, headers=headers), timeout=5) as r: return r.status, json.loads(r.read())
        except urllib.error.HTTPError as e: return e.code, json.loads(e.read())

    def test_keys_and_provisioning(self):
        import hashlib, hmac, time
        secret = b"s" * 40
        for cls in (vs.Base,): cls.log_message = lambda *a: None
        api = self.serve(vs.api_handler(self.vault)); prov = self.serve(vs.provision_handler(self.vault, secret, "http://vault-service:8000"))
        def ask(username="ada", key=secret, ts=None, credential="service"):
            body = json.dumps({"pluginId": "vault", "credentialId": credential, "username": username, "ts": ts or int(time.time())}).encode()
            return self.fetch(prov + "/provision", body, {"X-Provision-Signature": hmac.new(key, body, hashlib.sha256).hexdigest()})
        self.assertEqual(ask(key=b"t" * 40)[0], 401)
        self.assertEqual(ask(ts=1)[0], 401)
        self.assertEqual(ask("eve")[0], 403)
        self.assertEqual(ask(credential="other")[0], 404)
        first = ask()[1]["secret"]; second = ask("ada@example.org")[1]["secret"]
        self.assertEqual(self.fetch(api + "/me", headers={"Authorization": "Bearer " + first})[0], 401)
        self.assertEqual(self.fetch(api + "/me", headers={"Authorization": "Bearer " + second}), (200, {"state": "none", "email": "ada@example.org", "creator": False, "address": "ada@example.org", "apps": ""}))
        self.assertEqual(self.fetch(api + "/me")[0], 401)
        self.assertEqual(self.fetch(api + "/provision", b"{}")[0], 401)       # not served on the plugin's port
        with open(self.state.path) as f: self.assertNotIn(second, f.read())     # only its hash is kept
        self.assertEqual(os.stat(self.state.path).st_mode & 0o777, 0o600)

class Addresses(unittest.TestCase):
    def test_one_private_address_per_person(self):
        import ipaddress
        a, b = vs.client_address("ada"), vs.client_address("bo")
        self.assertNotEqual(a, b); self.assertEqual(a, vs.client_address("ada"))
        self.assertFalse(ipaddress.ip_address(a).is_global)

if __name__ == "__main__": unittest.main()
