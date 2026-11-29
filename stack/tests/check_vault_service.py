"""Live check of vault-service and Vaultwarden on dev (bulwark-vault SPEC M0, proofs 2 and 3),
with a temporary person who is added to LLDAP and removed again, and a second one.
Runs inside the service's container, which has the secrets:
  set -a; . ./.env; set +a
  docker compose exec -T -e LLDAP_ADMIN_PASSWORD vault-service python3 - < tests/check_vault_service.py
Nothing secret is printed."""
import base64, hashlib, hmac, json, os, secrets, sys, time, urllib.error, urllib.parse, urllib.request
sys.path.insert(0, "/app")
import service as vs

ok = {}
ONE, TWO = "vault-check-one", "vault-check-two"
BASE = os.environ["LDAP_BASE_DN"]
MAILS = {p: f"{p}@check.invalid" for p in (ONE, TWO)}
PASSWORDS = {p: secrets.token_urlsafe(24) for p in MAILS}

def call(url, method="GET", data=None, headers={}):
    r = urllib.request.Request(url, method=method, data=data, headers=headers)
    try:
        with urllib.request.urlopen(r, timeout=30) as a: raw, code = a.read(), a.status
    except urllib.error.HTTPError as e: raw, code = e.read(), e.code
    try: return code, json.loads(raw) if raw else None
    except ValueError: return code, None

# ── LLDAP (administrator, for the temporary people only) ────────────
def post(path, body, headers={}):
    return call("http://lldap:17170" + path, "POST", json.dumps(body).encode(), {"Content-Type": "application/json", **headers})
token = post("/auth/simple/login", {"username": "admin", "password": os.environ["LLDAP_ADMIN_PASSWORD"]})[1]["token"]
def gql(query, **variables):
    out = post("/api/graphql", {"query": query, "variables": variables}, {"Authorization": "Bearer " + token})[1]
    if out.get("errors"): raise RuntimeError(out["errors"][0]["message"])
    return out["data"]
GROUP = next(g["id"] for g in gql("{ groups { id displayName } }")["groups"] if g["displayName"] == "konbi")

def provision(person):
    body = json.dumps({"pluginId": "vault", "credentialId": "service", "username": person, "ts": int(time.time())}).encode()
    sig = hmac.new(os.environ["VAULT_PROVISION_SECRET"].encode(), body, hashlib.sha256).hexdigest()
    return call("http://127.0.0.1:8001/provision", "POST", body, {"X-Provision-Signature": sig})

def api(key, method, path, body=None, form=None, session=None):
    headers = {"Authorization": "Bearer " + key}
    data = None
    if body is not None: data = json.dumps(body).encode(); headers["Content-Type"] = "application/json"
    if form is not None: data = urllib.parse.urlencode(form).encode(); headers["Content-Type"] = "application/x-www-form-urlencoded"
    if session: headers["X-Vault-Token"] = "Bearer " + session
    return call("http://127.0.0.1:8000" + path, method, data, headers)

def sign_in_hash(person, password=None):
    password = (password or PASSWORDS[person]).encode()
    master = hashlib.pbkdf2_hmac("sha256", password, MAILS[person].encode(), 600000)
    return base64.b64encode(hashlib.pbkdf2_hmac("sha256", master, password, 1)).decode()

def registration(person):
    # The server can't read the keys, so for this check they are random text.
    mail, kdf = MAILS[person], {"kdf": 0, "kdfIterations": 600000, "kdfMemory": None, "kdfParallelism": None}
    opaque = lambda: "2." + "|".join(base64.b64encode(secrets.token_bytes(n)).decode() for n in (16, 64, 32))
    return {"email": mail, "masterPasswordAuthentication": {"kdf": kdf, "salt": mail, "masterPasswordAuthenticationHash": sign_in_hash(person)},
            "masterPasswordUnlock": {"kdf": kdf, "salt": mail, "masterKeyWrappedUserKey": opaque()},
            "userAsymmetricKeys": {"publicKey": base64.b64encode(secrets.token_bytes(294)).decode(), "encryptedPrivateKey": opaque()}}

def sign_in(key, person, password=None):
    return api(key, "POST", "/identity/connect/token", form={
        "grant_type": "password", "username": MAILS[person], "password": sign_in_hash(person, password), "scope": "api offline_access",
        "client_id": "web", "deviceType": "14", "deviceIdentifier": "6f1b2c3d-0000-4000-8000-" + person[-3:].encode().hex().ljust(12, "0"), "deviceName": "check"})

def until(fn, seconds=90):
    end = time.time() + seconds
    while time.time() < end:
        if fn(): return True
        time.sleep(3)
    return False

vw = vs.Vaultwarden("http://vaultwarden:80", os.environ["VAULT_ADMIN_TOKEN"])
try:
    for p in MAILS:
        gql("mutation($u: CreateUserInput!) { createUser(user: $u) { id } }", u={"id": p, "email": MAILS[p], "displayName": p})
        gql("mutation($u: String!, $g: Int!) { addUserToGroup(userId: $u, groupId: $g) { ok } }", u=p, g=GROUP)
    gql("mutation($u: CreateUserInput!) { createUser(user: $u) { id } }", u={"id": "vault-check-out", "email": "out@check.invalid", "displayName": "outsider"})
    ok["outsider gets no key"] = provision("vault-check-out")[0] == 403
    keys = {p: provision(p)[1]["secret"] for p in MAILS}
    one, two = keys[ONE], keys[TWO]
    ok["no key, no answer"] = api("kv_wrong", "GET", "/me")[0] == 401
    me = api(one, "GET", "/me")[1]
    ok["no vault yet"] = (me["state"], me["email"]) == ("none", MAILS[ONE])
    ok["not for another address"] = api(one, "POST", "/register", registration(TWO))[0] == 403
    ok["sign-up stays closed"] = call("http://vaultwarden:80/identity/accounts/register/send-verification-email", "POST",
                                      json.dumps({"email": "stranger@check.invalid"}).encode(), {"Content-Type": "application/json"})[0] == 400
    vw.invite(MAILS[ONE])                                              # a creation that stopped half way
    ok["half made counts as none"] = api(one, "GET", "/me")[1]["state"] == "none"
    made = api(one, "POST", "/register", registration(ONE))
    ok["created, after the half made one"] = made[0] == 200 and made[1]["state"] == "ready"
    ok["not twice"] = api(one, "POST", "/register", registration(ONE))[0] == 409
    ok["second person created"] = api(two, "POST", "/register", registration(TWO))[0] == 200
    ok["derivation settings"] = api(one, "POST", "/identity/accounts/prelogin", {"email": MAILS[ONE]})[1].get("kdfIterations") == 600000
    ok["wrong password refused"] = sign_in(one, ONE, "not the password")[0] == 400
    signed = sign_in(one, ONE)
    session = (signed[1] or {}).get("access_token", "")
    ok["signed in"] = signed[0] == 200 and bool(session)
    ok["reads own vault"] = api(one, "GET", "/api/sync?excludeDomains=true", session=session)[0] == 200
    ok["another person can't use the session"] = api(two, "GET", "/api/sync?excludeDomains=true", session=session) [0] == 403
    ok["can't sign in as another"] = sign_in(two, ONE)[0] == 403
    forged = session.rsplit(".", 1)[0] + "." + "A" * 342
    ok["Vaultwarden's 401 becomes 403"] = api(one, "GET", "/api/accounts/revision-date", session=forged)[0] == 403
    ok["no list of people for someone who manages nothing"] = api(one, "GET", "/people")[0] == 403
    ok["unlisted routes"] = all(api(one, m, path, session=session)[0] == 404 for m, path in
                                (("GET", "/admin/users"), ("GET", "/api/accounts/profile"), ("PUT", "/api/accounts"), ("POST", "/identity/accounts/register/finish")))
    # The account: a new master password, then a new konbi address.
    opaque = registration(ONE)["masterPasswordUnlock"]["masterKeyWrappedUserKey"]
    kdf, second = {"kdf": 0, "kdfIterations": 600000, "kdfMemory": None, "kdfParallelism": None}, secrets.token_urlsafe(24)
    change = lambda salt: {"masterPasswordHash": sign_in_hash(ONE), "authenticationData": {"salt": salt, "kdf": kdf, "masterPasswordAuthenticationHash": sign_in_hash(ONE, second)},
                           "unlockData": {"salt": salt, "kdf": kdf, "masterKeyWrappedUserKey": opaque}}
    ok["no password change for another address"] = api(one, "POST", "/api/accounts/kdf", change(MAILS[TWO]), session=session)[0] == 403
    ok["a new master password"] = api(one, "POST", "/api/accounts/kdf", change(MAILS[ONE]), session=session)[0] == 200
    PASSWORDS[ONE] = second
    signed = sign_in(one, ONE)
    session = (signed[1] or {}).get("access_token", "")
    ok["signs in with it"] = signed[0] == 200
    old_mail, new_mail = MAILS[ONE], "vault-check-moved@check.invalid"
    gql("mutation($u: UpdateUserInput!) { updateUser(user: $u) { ok } }", u={"id": ONE, "email": new_mail})
    ok["the new address is noticed"] = until(lambda: api(one, "GET", "/me")[1].get("address") == new_mail)
    ok["the vault stays under the old one"] = api(one, "GET", "/me")[1]["email"] == old_mail
    first = {"masterPasswordHash": sign_in_hash(ONE), "newEmail": new_mail}
    ok["it moves to no other address"] = api(one, "POST", "/api/accounts/email-token", {**first, "newEmail": "else@check.invalid"}, session=session)[0] == 403
    ok["asks to move"] = api(one, "POST", "/api/accounts/email-token", first, session=session)[0] == 200
    MAILS[ONE] = new_mail
    moved = sign_in_hash(ONE)
    ok["moves"] = api(one, "POST", "/api/accounts/email", {**first, "newMasterPasswordHash": moved, "key": opaque, "token": "0"}, session=session)[0] == 200
    ok["is under the new address"] = api(one, "GET", "/me")[1]["email"] == new_mail
    ok["and signs in there"] = api(one, "POST", "/identity/accounts/prelogin", {"email": new_mail})[0] == 200 and sign_in(one, ONE)[0] == 200
    codes = [sign_in(one, ONE, "guess " + str(i))[0] for i in range(14)]
    ok["guessing is slowed"] = 429 in codes
    ok["the limit is per person"] = sign_in(two, TWO)[0] == 200
    gql("mutation($u: String!, $g: Int!) { removeUserFromGroup(userId: $u, groupId: $g) { ok } }", u=TWO, g=GROUP)
    aid = vw.by_mail(MAILS[TWO])["id"]
    ok["a leaver is disabled"] = until(lambda: vw.by_id(aid)["userEnabled"] is False)
    ok["and refused"] = api(two, "GET", "/me")[0] == 403
    gql("mutation($u: String!, $g: Int!) { addUserToGroup(userId: $u, groupId: $g) { ok } }", u=TWO, g=GROUP)
    ok["enabled again on return"] = until(lambda: vw.by_id(aid)["userEnabled"] is True)
    ok["and signs in again"] = until(lambda: sign_in(two, TWO)[0] == 200, 70)
finally:
    for p, mail in MAILS.items():
        account = vw.by_mail(mail)
        if account: vw.delete(account["id"])
    for p in (*MAILS, "vault-check-out"):
        try: gql("mutation($u: String!) { deleteUser(userId: $u) { ok } }", u=p)
        except RuntimeError: pass
for name, passed in ok.items(): print("ok  " if passed else "FAIL", name)
good = len(ok) == 34 and all(ok.values())
print("vault-service live ok:", good, f"({sum(ok.values())} of {len(ok)})")
sys.exit(0 if good else 1)
