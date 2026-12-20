"""Immich for the Photos plugin (bulwark-immich): the admin account (first run), sign-in
with Authelia, machine learning on demand (ml-gate wakes Immich's service), and the
connect service's admin API key, limited to adminUser.*: written to .env as
IMMICH_ADMIN_API_KEY when it is made (Immich shows a key once). Then `docker compose up -d`
gives it to sftpgo-hooks. With PHOTOS_URL set to Immich's address inside the stack (no public
address), sign-in with Authelia is off. Idempotent.
Usage: python3 -I scripts/setup-immich.py   (reads ../.env; calls the immich-server container)"""
import json, os, re, subprocess, sys, urllib.error, urllib.request

HERE = os.path.dirname(os.path.abspath(__file__))
ENV_FILE = os.path.join(HERE, "..", ".env")
PERMS = ["adminUser.read", "adminUser.create", "adminUser.update", "adminUser.delete"]

def brand(env):
    return env.get("BRAND_NAME") or "konbi"

def key_name(env):
    return f"{brand(env)} connect"

def read_env():
    env = {}
    for line in open(ENV_FILE):
        m = re.match(r'^([A-Z_][A-Z0-9_]*)=(?:"([^"]*)"|([^#\s]*))', line)
        if m: env[m.group(1)] = m.group(2) if m.group(2) is not None else m.group(3)
    return env

def save(path, key, value):
    """Set key in the .env file (its last line of that name, which is the one read)."""
    with open(path) as f: lines = f.read().split("\n")
    at = [i for i, line in enumerate(lines) if line.startswith(key + "=")]
    if at: lines[at[-1]] = f"{key}={value}"
    else: lines[-1:] = [lines[-1], f"{key}={value}", ""] if lines[-1] else [f"{key}={value}", ""]
    with open(path, "w") as f: f.write("\n".join(lines))

def call(api, method, path, body=None, token=None):
    h = {"Content-Type": "application/json", **({"Authorization": f"Bearer {token}"} if token else {})}
    req = urllib.request.Request(api + path, method=method, headers=h, data=json.dumps(body).encode() if body is not None else None)
    try:
        with urllib.request.urlopen(req, timeout=30) as r: raw = r.read(); return r.status, (json.loads(raw) if raw else None)
    except urllib.error.HTTPError as e: return e.code, e.read()[:200]
    except OSError as e: sys.exit(f"{api}: {e}")

def container_api():
    """Immich's API by the container's address: needs no name, certificate or public site."""
    run = lambda *c: subprocess.run(c, cwd=os.path.join(HERE, ".."), check=True, capture_output=True, text=True).stdout.split()
    ids = run("docker", "compose", "ps", "-q", "immich-server")
    ips = run("docker", "inspect", "-f", "{{range .NetworkSettings.Networks}}{{.IPAddress}} {{end}}", ids[0]) if ids else []
    if not ips: sys.exit("immich-server isn't running")
    return f"http://{ips[0]}:2283/api"

def main():
    env = read_env()
    api = container_api()
    url = env.get("PHOTOS_URL") or f"https://photos.{env['BASE_DOMAIN']}"
    public = url.startswith("https:")
    admin = "admin@" + env["MAIL_DOMAIN"]
    status, _ = call(api, "POST", "/auth/admin-sign-up", {"email": admin, "password": env["IMMICH_ADMIN_PASSWORD"], "name": "Admin"})
    print("admin account:", "created" if status in (200, 201) else "exists", file=sys.stderr)
    status, login = call(api, "POST", "/auth/login", {"email": admin, "password": env["IMMICH_ADMIN_PASSWORD"]})
    if status not in (200, 201): sys.exit(f"admin sign-in failed: {status}")
    token = login["accessToken"]
    try:
        # Sign-in with Authelia (OIDC) for Immich's web and mobile apps. Password sign-in
        # stays on: the provisioning service uses it with one-time random passwords.
        status, cfg = call(api, "GET", "/system-config", token=token)
        if status != 200: sys.exit(f"read settings failed: {status}")
        cfg["oauth"].update({
            "enabled": public, "issuerUrl": f"https://auth.{env['BASE_DOMAIN']}",
            "clientId": "immich", "clientSecret": env["IMMICH_OIDC_CLIENT_SECRET"],
            "scope": "openid email profile", "tokenEndpointAuthMethod": "client_secret_post",
            "autoRegister": True, "autoLaunch": True, "buttonText": f"Sign in with {brand(env)}",
            "storageLabelClaim": "preferred_username", "mobileOverrideEnabled": False,
        })
        cfg.setdefault("server", {})["externalDomain"] = url if public else ""
        # In a private directory people are not offered to each other when an album is shared.
        cfg["server"]["publicUsers"] = (env.get("DIRECTORY") or "open") == "open"
        # Faces, search by content, text, duplicates: Immich calls ml-gate, which wakes the service
        # (it runs only when used, README "On demand").
        cfg["machineLearning"]["enabled"] = True
        cfg["machineLearning"]["urls"] = ["http://ml-gate:3003"]
        status, res = call(api, "PUT", "/system-config", cfg, token=token)
        if status != 200: sys.exit(f"save settings failed: {status} {res}")
        print(f"sign-in with Authelia {'set' if public else 'off (no public address)'}, machine learning on demand", file=sys.stderr)
        # What arrived while machine learning was off or away: queue only what is missing.
        for job in ("smartSearch", "faceDetection", "facialRecognition", "ocr"):
            status, _ = call(api, "PUT", f"/jobs/{job}", {"command": "start", "force": False}, token=token)
            print(f"job {job}: {'queued' if status in (200, 201) else f'not queued ({status})'}", file=sys.stderr)
        _, keys = call(api, "GET", "/api-keys", token=token)
        mine = [k for k in keys or [] if k.get("name") == key_name(env)]
        if mine and env.get("IMMICH_ADMIN_API_KEY"):
            print(f"key '{key_name(env)}' exists (kept)", file=sys.stderr)
        else:
            for k in mine: call(api, "DELETE", f"/api-keys/{k['id']}", token=token)
            status, made = call(api, "POST", "/api-keys", {"name": key_name(env), "permissions": PERMS}, token=token)
            if status not in (200, 201): sys.exit(f"create key failed: {status} {made}")
            save(ENV_FILE, "IMMICH_ADMIN_API_KEY", made["secret"])
            print(f"key '{key_name(env)}' made and written to .env", file=sys.stderr)
        # backup-service's: which account is whose, nothing else.
        name = f"{brand(env)} backups"
        mine = [k for k in keys or [] if k.get("name") == name]
        if not (mine and env.get("IMMICH_BACKUP_API_KEY")):
            for k in mine: call(api, "DELETE", f"/api-keys/{k['id']}", token=token)
            status, made = call(api, "POST", "/api-keys", {"name": name, "permissions": ["adminUser.read"]}, token=token)
            if status not in (200, 201): sys.exit(f"create key failed: {status} {made}")
            save(ENV_FILE, "IMMICH_BACKUP_API_KEY", made["secret"])
            print(f"key '{name}' made and written to .env", file=sys.stderr)
    finally:
        call(api, "POST", "/auth/logout", token=token)

if __name__ == "__main__":
    main()
