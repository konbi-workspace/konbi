"""The two ends of tests/run_vault_restore.sh, run inside vault-service's container:
  write   makes a check account with one item named after MARK, and prints a fingerprint
  read    signs in on the restored copy, finds that item, and prints the same fingerprint
  clean   deletes the check account
The account belongs to no real person and its keys are random text. Nothing secret is printed."""
import base64, hashlib, json, os, sys, urllib.parse
sys.path.insert(0, "/app")
import service as vs

MAIL, WHO = "vault-check-restore@check.invalid", "vault-check-restore"
mode = sys.argv[1]
vw = vs.Vaultwarden("http://vaultwarden:80", os.environ["VAULT_ADMIN_TOKEN"])

def opaque(raw): return "2." + "|".join(base64.b64encode(b).decode() for b in (hashlib.sha256(raw).digest()[:16], raw, hashlib.sha256(raw).digest()))

def password_hash(mark):
    master = hashlib.pbkdf2_hmac("sha256", mark.encode(), MAIL.encode(), 600000)
    return base64.b64encode(hashlib.pbkdf2_hmac("sha256", master, mark.encode(), 1)).decode()

def call(method, path, body=None, form=None, token=None):
    headers = {"Accept": "application/json", "Bitwarden-Client-Version": "2025.1.0"}
    if token: headers["Authorization"] = "Bearer " + token
    if body is not None: body = json.dumps(body); headers["Content-Type"] = "application/json"
    if form is not None: body = urllib.parse.urlencode(form); headers["Content-Type"] = "application/x-www-form-urlencoded"
    status, _, raw = vw.request(method, path, body, headers, WHO)
    if status != 200: raise SystemExit(f"{method} {path.split('?')[0]}: {status}")
    return json.loads(raw)

def sign_in(mark):
    return call("POST", "/identity/connect/token", form={
        "grant_type": "password", "username": MAIL, "password": password_hash(mark), "scope": "api offline_access",
        "client_id": "web", "deviceType": "14", "deviceIdentifier": "6f1b2c3d-0000-4000-8000-000000000002", "deviceName": "check"})["access_token"]

def fingerprint():
    """The accounts, and who vault-service says owns them: the same on both sides."""
    state = vs.State("/state/vault.json").data
    seen = [sorted(u["id"] for u in vw.users()), state["keys"], state["accounts"]]
    return "fingerprint " + hashlib.sha256(json.dumps(seen, sort_keys=True).encode()).hexdigest()

if mode == "clean":
    account = vw.by_mail(MAIL)
    if account: vw.delete(account["id"])
    raise SystemExit(0)

mark = os.environ["MARK"]
name = opaque(mark.encode())
if mode == "write":
    old = vw.by_mail(MAIL)
    if old: vw.delete(old["id"])
    kdf = {"kdf": 0, "kdfIterations": 600000, "kdfMemory": None, "kdfParallelism": None}
    vw.invite(MAIL)
    vw.register(WHO, MAIL, "restore check", {
        "email": MAIL, "masterPasswordAuthentication": {"kdf": kdf, "salt": MAIL, "masterPasswordAuthenticationHash": password_hash(mark)},
        "masterPasswordUnlock": {"kdf": kdf, "salt": MAIL, "masterKeyWrappedUserKey": opaque(os.urandom(64))},
        "userAsymmetricKeys": {"publicKey": base64.b64encode(os.urandom(294)).decode(), "encryptedPrivateKey": opaque(os.urandom(64))}})
    item = {"type": 2, "name": name, "secureNote": {"type": 0}, "encryptedFor": vw.by_mail(MAIL)["id"]}
    call("POST", "/api/ciphers", item, token=sign_in(mark))
    print("ok   wrote an item")
else:
    account = vw.by_mail(MAIL)
    if not account: raise SystemExit("the check account is not in the restored copy")
    if not account.get("userEnabled", True): vw.enable(account["id"])     # the running stack disables it: nobody's
    items = call("GET", "/api/sync?excludeDomains=true", token=sign_in(mark))["ciphers"]
    if [i["name"] for i in items] != [name]: raise SystemExit("the item is not in the restored copy")
    print("ok   signed in on the restored copy and found the item")
print(fingerprint())
