"""Chat milestone M0, proof 3 and the server side of proof 2 (bulwark-chatto): provisioned
tokens, one-time tickets, offboarding and return, recovery from a changed password.
Needs compose.chat.yaml running. Test accounts only: it ends alice's token, and
deactivates bob and enables bob again. Run in the account service's container:
  docker compose -f compose.yaml -f compose.chat.yaml exec -T sftpgo-hooks python - < tests/check_chat_accounts.py
"""
import hashlib, hmac, json, os, secrets, sys, time, urllib.request, urllib.error
sys.path.insert(0, "/app"); import chat_connect as c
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
viewer = lambda t: c.api("/api/connect/chatto.api.v1.ViewerService/GetViewer", {}, t)
s, a = provision("api", "alice"); token = a.get("secret")
ok(s == 200 and a.get("origin") == "http://chatto:4000" and viewer(token)[1]["user"]["profile"]["login"] == "alice", "provisioned token signs alice in")
ok(provision("api", "alice")[1].get("secret") == token, "a token Chatto still accepts is given again")
c.api("/auth/revoke-token", {"token": token})
ok(viewer(token)[0] == 401, "revoked token is refused (what the proxy sees)")
s, a2 = provision("api", "alice")
ok(s == 200 and a2["secret"] != token and viewer(a2["secret"])[0] == 200, "asked again: a new token that works")
ok(provision("api", "mail-sorter")[0] == 403, "someone outside the group gets nothing")
key = provision("service", "alice")[1]["secret"]
ticket = lambda k: post("http://127.0.0.1:8005/ticket", {}, {"Authorization": "Bearer " + k})
redeem = lambda t, secret=None: post("http://127.0.0.1:8005/redeem", {"ticket": t}, {"X-Relay-Secret": secret if secret is not None else os.environ["CHAT_RELAY_SECRET"]})
s, t = ticket(key); ok(s == 200, "ticket issued with the person's key")
ok(ticket("wrong")[0] == 401, "no ticket without a key")
ok(redeem(t["ticket"], "x" * 64)[0] == 403, "redeeming needs the relay's secret")
s, r = redeem(t["ticket"]); ok(s == 200 and viewer(r["token"])[0] == 200, "relay redeems it for a working token")
ok(redeem(t["ticket"])[0] == 401, "a ticket works once")
s, b = provision("api", "bob"); bob = b["secret"]; bkey = provision("service", "bob")[1]["secret"]
state = c.load(); password = state["people"]["bob"]["password"]; refresh = state["people"]["bob"]["refresh"]
try:
    c.set_active("bob", False, state)
    ok(viewer(bob)[0] == 401, "deactivated: bob's token is refused")
    ok(c.api("/oauth/token", {"grant_type": "refresh_token", "refresh_token": refresh})[0] >= 400, "deactivated: renewal refused")
    ok(c.api("/auth/login", {"login": "bob", "password": password})[0] >= 400, "deactivated: sign-in refused")
    ok(ticket(bkey)[0] == 401, "deactivated: ticket key dropped")
finally:
    c.set_active("bob", True, c.load())
s, b2 = provision("api", "bob"); ok(s == 200 and viewer(b2["secret"])[0] == 200 and c.load()["people"]["bob"]["password"] == password, "back again: bob signs in, same account and password")

# An admin can change a password in Chatto: the service then sets its own again.
st = c.load(); r = st["people"]["bob"]; old = r["password"]
c.operator("SetUserPassword", {"userId": r["id"], "password": secrets.token_urlsafe(30)})    # as an admin would
for k in ("token", "refresh", "expires"): r.pop(k, None)
c.save(st)
t = c.issue_api("bob", c.hooks.lookup("bob"))
s, d = c.api("/api/connect/chatto.api.v1.ViewerService/GetViewer", {}, t)
ok(s == 200 and c.load()["people"]["bob"]["password"] != old, "recovers after someone else changed the password")
print("ok:", not failed); sys.exit(bool(failed))
