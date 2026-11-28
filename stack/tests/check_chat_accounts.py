"""Chat's account service against the running stack: provisioned tokens, one-time tickets,
offboarding and return, a changed password, a username given to someone else, and what
chat.<domain> refuses. Test accounts only: it ends alice's token, deactivates bob and
enables bob again, and makes and deletes two "chk-reuse" accounts. Run in the service:
  . ./.env && docker compose exec -T -e CHAT_CHECK_HOST=chat.$BASE_DOMAIN chat-service python - < tests/check_chat_accounts.py
"""
import hashlib, hmac, http.client, json, os, secrets, shutil, sys, time, urllib.request, urllib.error
sys.path.insert(0, "/app"); import accounts as a, chatto, directory
failed = []
def ok(cond, text):
    print(("PASS " if cond else "FAIL ") + text)
    if not cond: failed.append(text)
def post(url, body, headers={}):
    try:
        with urllib.request.urlopen(urllib.request.Request(url, body if isinstance(body, bytes) else json.dumps(body).encode(), {"Content-Type": "application/json", **headers}), timeout=20) as r: return r.status, json.loads(r.read() or b"{}")
    except urllib.error.HTTPError as e: return e.code, {}
def provision(credential, user):
    body = json.dumps({"pluginId": "chat", "credentialId": credential, "username": user, "ts": int(time.time())}).encode()
    return post("http://127.0.0.1:8003/provision", body, {"X-Provision-Signature": hmac.new(os.environ["PROVISION_SECRET"].encode(), body, hashlib.sha256).hexdigest()})
viewer = lambda t: chatto.api("/api/connect/chatto.api.v1.ViewerService/GetViewer", {}, t)
def active(uid, on):
    with a.locked(uid): a.set_active(uid, a.record(uid), on)

s, got = provision("api", "alice"); token = got.get("secret")
ok(s == 200 and got.get("origin") == "http://chatto:4000" and viewer(token)[1]["user"]["profile"]["login"] == "alice", "provisioned token signs alice in")
ok(provision("api", "alice")[1].get("secret") == token, "a token Chatto still accepts is given again")
chatto.api("/auth/revoke-token", {"token": token})
ok(viewer(token)[0] == 401, "revoked token is refused (what the proxy sees)")
s, got = provision("api", "alice")
ok(s == 200 and got["secret"] != token and viewer(got["secret"])[0] == 200, "asked again: a new token that works")
ok(provision("api", "mail-sorter")[0] == 403, "someone outside the group gets nothing")
s, got = provision("tickets", "alice"); key = got["secret"]
ok(got["origin"] == "http://chat-service:8005", "the ticket key is for the account service")
ticket = lambda k: post("http://127.0.0.1:8005/ticket", {}, {"Authorization": "Bearer " + k})
redeem = lambda t, secret=None: post("http://127.0.0.1:8005/redeem", {"ticket": t}, {"X-Relay-Secret": secret if secret is not None else os.environ["CHAT_RELAY_SECRET"]})
s, t = ticket(key); ok(s == 200, "ticket issued with the person's key")
ok(ticket("wrong")[0] == 401, "no ticket without a key")
ok(redeem(t["ticket"], "x" * 64)[0] == 403, "redeeming needs the relay's secret")
s, r = redeem(t["ticket"]); ok(s == 200 and viewer(r["token"])[0] == 200, "relay redeems it for a working token")
ok(redeem(t["ticket"])[0] == 401, "a ticket works once")

bob = provision("api", "bob")[1]["secret"]; bkey = provision("tickets", "bob")[1]["secret"]
password = a.record("bob")["password"]; refresh = a.record("bob")["refresh"]
try:
    active("bob", False)
    ok(viewer(bob)[0] == 401, "deactivated: bob's token is refused")
    ok(chatto.api("/oauth/token", {"grant_type": "refresh_token", "refresh_token": refresh})[0] >= 400, "deactivated: renewal refused")
    ok(chatto.api("/auth/login", {"login": "bob", "password": password})[0] >= 400, "deactivated: sign-in refused")
    ok(ticket(bkey)[0] == 401, "deactivated: ticket key dropped")
finally:
    active("bob", True)
s, got = provision("api", "bob"); ok(s == 200 and viewer(got["secret"])[0] == 200 and a.record("bob")["password"] == password, "back again: bob signs in, same account and password")

# An admin can change a password in Chatto: the service then sets its own again.
rec = a.record("bob")
chatto.operator("SetUserPassword", {"userId": rec["id"], "password": secrets.token_urlsafe(30)})    # as an admin would
for k in ("token", "refresh", "expires"): rec.pop(k, None)
a.put("bob", rec)
s, got = provision("api", "bob")
ok(s == 200 and viewer(got["secret"])[0] == 200 and a.record("bob")["password"] != password, "recovers after someone else changed the password")

# A username stays the person's.
rec = a.record("alice"); mine = a.access_token("alice", rec)
status, d = chatto.api("/api/connect/chatto.api.v1.UserService/UpdateUserProfile", {"userId": rec["id"], "login": "alice-renamed", "updateMask": "login"}, mine)
ok(status >= 400 and chatto.get_user(rec["id"])["login"] == "alice", "a person can't change their own username")
chatto.operator("UpdateUser", {"userId": rec["id"], "login": "alice-renamed"})            # as an admin could
with a.locked("alice"): a.keep_login("alice", rec)
ok(chatto.get_user(rec["id"])["login"] == "alice", "a changed username is given back")

# A username given to someone else, on a copy of the state: the running service doesn't see it.
service = a.record(a.SERVICE)
a.STATE = "/tmp/check-chat.json"
for f in (a.STATE, a.STATE + ".lock"):
    if os.path.exists(f): os.remove(f)
a.put(a.SERVICE, service)
person = lambda who: directory.Person("chk-reuse", "chk-reuse@konbi.test", "Check", who, True)
made, subject = [], f"check-{secrets.token_hex(8)}"
try:
    with a.locked("chk-reuse"):
        a.PROVIDER = "authelia"
        first = a.ensure(person("one")); made.append(first["id"]); a.link("chk-reuse", first, subject)
        old_token = a.access_token("chk-reuse", first)
        second = a.ensure(person("two")); made.append(second["id"])
        old = chatto.operator("GetUser", {"userId": first["id"]})
        ok(second["id"] != first["id"] and viewer(a.access_token("chk-reuse", second))[0] == 200, "username given again: a new account")
        ok(viewer(old_token)[0] == 401 and "chk-reuse-left-" in json.dumps(old), "the earlier account is closed and renamed")
        a.link("chk-reuse", second, subject)
        ok(second.get("subject") == subject, "its Authelia identifier moves to the new account")
        rooms = chatto.api("/api/connect/chatto.api.v1.RoomDirectoryService/ListRooms", {}, second["token"])
        ok(rooms[0] == 200, f"the new account, without a verified address, reads the room list ({rooms[0]})")
finally:
    for user_id in made: chatto.operator("DeleteUser", {"userId": user_id})
    os.remove(a.STATE)

# chat.<domain>, through Caddy, with paths sent as written.
host = os.environ.get("CHAT_CHECK_HOST", "")
def public(method, path):
    c = http.client.HTTPSConnection(host, 8443, timeout=20)
    c.request(method, path, b"{}", {"Content-Type": "application/json"})
    status = c.getresponse().status; c.close(); return status
if host:
    refused = ["/auth/login", "/auth/browser/login", "/auth/register", "/auth/register/complete", "/auth/browser/register/complete",
               "/auth/register/verify-code", "/auth/forgot-password", "/auth/reset-password", "/auth/verify-email/request-code",
               "//auth/login", "/AUTH/login", "/%61uth/login", "/auth/%6cogin", "/auth/providers/../login", "/auth/providers/%2e%2e/login",
               "/api/connect/chatto.api.v1.MyAccountService/ChangePassword", "/api/connect/chatto.admin.v1.AdminUserService/ChangeUserPassword",
               "/api/connect/chatto.auth.v1.ServerSetupService/CompleteSetup", "/debug/pprof/", "/metrics"]
    passed = {p: public("POST", p) for p in refused}
    # Anything but success will do for the spellings Chatto itself doesn't know; the plain ones are Caddy's 403.
    wrong = {p: s for p, s in passed.items() if s < 400 or (p.islower() and "%" not in p and ".." not in p and "//" not in p and s != 403)}
    ok(not wrong, f"chat.<domain> refuses every password route{' but ' + json.dumps(wrong) if wrong else ''}")
    ok(public("GET", "/auth/providers/authelia") in (302, 303, 307) and public("GET", "/") == 200, "chat.<domain> serves the web app and its Authelia sign-in")
    ok(public("GET", "/auth/browser/csrf") != 403, "chat.<domain> passes the session calls on")
else:
    print("SKIP chat.<domain> (set CHAT_CHECK_HOST)")
print("ok:", not failed); sys.exit(bool(failed))
