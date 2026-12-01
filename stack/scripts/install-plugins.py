"""Install konbi's Bulwark plugins into the dev stack through Bulwark's admin API.
Turns plugins on (policy pluginsEnabled), uploads each zip, enables it for everyone
and sets its admin config; also konbi's other webmail policy (calendar tasks on, the
directory sync's account left out of the directory). Idempotent.
Usage: python3 -I scripts/install-plugins.py [path/to/plugin.zip ...]
Default: ../../bulwark-sftpgo/bulwark-sftpgo.zip (build it with `npm run package` there)."""
import http.cookiejar, json, os, re, sys, urllib.request, uuid

HERE = os.path.dirname(os.path.abspath(__file__))
env = {}
for line in open(os.path.join(HERE, "..", ".env")):
    m = re.match(r"^([A-Z_][A-Z0-9_]*)=([^#\s]*)", line)
    if m: env[m.group(1)] = m.group(2)
BASE = f"https://mail.{env['BASE_DOMAIN']}"
# plugin id -> admin config (configSchema values)
CONFIG = {"drive": {"serverUrl": f"https://files.{env['BASE_DOMAIN']}", "signIn": False,   # keys are handed out: no "Connect" page here
                     "editorUrl": f"https://docs.{env['BASE_DOMAIN']}",
        "drawUrl": f"https://draw.{env['BASE_DOMAIN']}",
                     "davUrl": f"https://dav.{env['BASE_DOMAIN']}"},   # SFTP and FTP are off in dev
          # Photos (bulwark-immich): each person's Immich key is handed out too.
          "photos": {"serverUrl": f"https://photos.{env['BASE_DOMAIN']}"}}

jar = http.cookiejar.CookieJar()
opener = urllib.request.build_opener(urllib.request.HTTPCookieProcessor(jar))

def call(method, path, body=None, ctype="application/json"):
    data = json.dumps(body).encode() if ctype == "application/json" and body is not None else body
    req = urllib.request.Request(BASE + path, data=data, method=method, headers={"Origin": BASE, **({"Content-Type": ctype} if data else {})})
    try:
        with opener.open(req) as r: raw = r.read()
    except urllib.error.HTTPError as e:
        sys.exit(f"{method} {path}: HTTP {e.code} {e.read()[:300].decode(errors='replace')}")
    return json.loads(raw) if raw else None

call("POST", "/api/admin/auth", {"password": env["BULWARK_ADMIN_PASSWORD"]})

policy = call("GET", "/api/admin/policy")
policy = policy.get("policy", policy)
changed = []
if not policy["features"].get("pluginsEnabled"):
    policy["features"]["pluginsEnabled"] = True; changed.append("plugins turned on")
# The calendar's own tasks (kept by Stalwart) are on: a default, never over a person's own
# choice. A stack that had the Tasks app locked them off.
features = policy["features"]
if not features.get("calendarTasksEnabled", True):
    features["calendarTasksEnabled"] = True; changed.append("calendar tasks on")
restrictions, defaults = policy.setdefault("restrictions", {}), policy.setdefault("defaults", {})
for key in ("enableCalendarTasks", "showTasksOnCalendar"):
    if restrictions.pop(key, None) is not None: changed.append(f"{key} unlocked")
    if defaults.get(key) is not True: defaults[key] = True; changed.append(f"{key} on by default")
# Nobody writes to the account that fills the team address book: not in the directory.
hidden = policy.get("directoryHiddenLocalparts") or []
if "directory-sync" not in hidden:
    policy["directoryHiddenLocalparts"] = [*hidden, "directory-sync"]; changed.append("directory-sync left out of the directory")
if changed:
    call("PUT", "/api/admin/policy", policy)
    print("policy:", ", ".join(changed))

zips = sys.argv[1:] or [os.path.join(HERE, "..", "..", "..", "bulwark-sftpgo", "bulwark-sftpgo.zip")]
for z in zips:
    if not os.path.exists(z): sys.exit(f"{z} is missing: run `npm run package` in the plugin repo")
    boundary = uuid.uuid4().hex
    body = (f"--{boundary}\r\nContent-Disposition: form-data; name=\"file\"; filename=\"{os.path.basename(z)}\"\r\n"
            f"Content-Type: application/zip\r\n\r\n").encode() + open(z, "rb").read() + f"\r\n--{boundary}--\r\n".encode()
    res = call("POST", "/api/admin/plugins", body, f"multipart/form-data; boundary={boundary}")
    plugin = res.get("plugin", res)
    pid, version = plugin["id"], plugin.get("version")
    call("PATCH", "/api/admin/plugins", {"id": pid, "enabled": True, "forceEnabled": True})
    for key, value in CONFIG.get(pid, {}).items():
        call("PUT", f"/api/admin/plugins/{pid}/config", {"key": key, "value": value})
    print(f"plugin {pid} {version}: installed, enabled for everyone")
# Drive was installed as "sftpgo" before 0.16.0 (its URLs said /apps/sftpgo): remove that copy.
if any((p.get("id") == "sftpgo") for p in (lambda r: r if isinstance(r, list) else r.get("plugins", []))(call("GET", "/api/admin/plugins") or [])):
    call("DELETE", "/api/admin/plugins", {"id": "sftpgo"})
    print("plugin sftpgo (old id of Drive): removed")
