"""Immich for the Photos plugin (bulwark-immich): the admin account (first run) and the
connect service's admin API key, limited to adminUser.* (prints IMMICH_ADMIN_API_KEY=...
when it makes one; a key is shown once). Text recognition is off; face recognition is off
unless .env says PHOTOS_FACES=on (README, "Optional parts"). Idempotent.
Usage: python3 -I scripts/setup-immich.py   (reads ../.env; calls https://photos.<domain>)"""
import json, os, re, sys, urllib.error, urllib.request

HERE = os.path.dirname(os.path.abspath(__file__))
env = {}
for line in open(os.path.join(HERE, "..", ".env")):
    m = re.match(r"^([A-Z_][A-Z0-9_]*)=([^#\s]*)", line)
    if m: env[m.group(1)] = m.group(2)
API = f"https://photos.{env['BASE_DOMAIN']}/api"
ADMIN = "admin@" + env.get("MAIL_DOMAIN", "konbi.test")
NAME = "konbi connect"
PERMS = ["adminUser.read", "adminUser.create", "adminUser.update", "adminUser.delete"]

def call(method, path, body=None, token=None):
    h = {"Content-Type": "application/json", **({"Authorization": f"Bearer {token}"} if token else {})}
    req = urllib.request.Request(API + path, method=method, headers=h, data=json.dumps(body).encode() if body is not None else None)
    try:
        with urllib.request.urlopen(req) as r: raw = r.read(); return r.status, (json.loads(raw) if raw else None)
    except urllib.error.HTTPError as e: return e.code, e.read()[:200]

status, _ = call("POST", "/auth/admin-sign-up", {"email": ADMIN, "password": env["IMMICH_ADMIN_PASSWORD"], "name": "Admin"})
print("admin account:", "created" if status in (200, 201) else "exists", file=sys.stderr)
status, login = call("POST", "/auth/login", {"email": ADMIN, "password": env["IMMICH_ADMIN_PASSWORD"]})
if status not in (200, 201): sys.exit(f"admin sign-in failed: {status}")
token = login["accessToken"]
try:
    # Sign-in with Authelia (OIDC) for Immich's web and mobile apps. Password sign-in
    # stays on: the provisioning service uses it with one-time random passwords.
    status, cfg = call("GET", "/system-config", token=token)
    if status == 200:
        cfg["oauth"].update({
            "enabled": True, "issuerUrl": f"https://auth.{env['BASE_DOMAIN']}",
            "clientId": "immich", "clientSecret": env["IMMICH_OIDC_CLIENT_SECRET"],
            "scope": "openid email profile", "tokenEndpointAuthMethod": "client_secret_post",
            "autoRegister": True, "autoLaunch": True, "buttonText": "Sign in with konbi",
            "storageLabelClaim": "preferred_username", "mobileOverrideEnabled": False,
        })
        cfg.setdefault("server", {})["externalDomain"] = f"https://photos.{env['BASE_DOMAIN']}"
        faces = env.get("PHOTOS_FACES") == "on"      # its models are for non-commercial use
        cfg["machineLearning"]["facialRecognition"]["enabled"] = faces
        cfg["machineLearning"]["ocr"]["enabled"] = False   # text in pictures: Photos never searches it
        status, res = call("PUT", "/system-config", cfg, token=token)
        print("oauth:", "set" if status == 200 else f"failed {status} {res}", file=sys.stderr)
        if status == 200: print("face recognition:", "on" if faces else "off", file=sys.stderr)
    _, keys = call("GET", "/api-keys", token=token)
    mine = [k for k in keys or [] if k.get("name") == NAME]
    if mine and env.get("IMMICH_ADMIN_API_KEY"):
        print(f"key '{NAME}' exists (kept)", file=sys.stderr)
    else:
        for k in mine: call("DELETE", f"/api-keys/{k['id']}", token=token)
        status, made = call("POST", "/api-keys", {"name": NAME, "permissions": PERMS}, token=token)
        if status not in (200, 201): sys.exit(f"create key failed: {status} {made}")
        print(f"IMMICH_ADMIN_API_KEY={made['secret']}")
finally:
    call("POST", "/auth/logout", token=token)
