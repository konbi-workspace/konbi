"""Install konbi's Bulwark plugins (Drive and Photos) through Bulwark's admin API.
Turns plugins on (policy pluginsEnabled), uploads each zip, enables it for everyone
and sets its admin config; also konbi's other webmail policy (calendar tasks on, the
directory sync's account left out of the directory). Idempotent.
Usage: python3 -I scripts/install-plugins.py [path/to/plugin.zip ...]
Default: the zips in ../plugins; where there are none (none on a server), those built next to
konbi-bulwark (its plugins/ folder), next to this repository (`npm run package` in plugins/bulwark-sftpgo, bulwark-immich, bulwark-vault, bulwark-vpn, bulwark-backup and bulwark-news)."""
import glob, http.cookiejar, io, json, os, re, sys, urllib.request, uuid, zipfile

HERE = os.path.dirname(os.path.abspath(__file__))
env = {}
for line in open(os.path.join(HERE, "..", ".env")):
    m = re.match(r"^([A-Z_][A-Z0-9_]*)=([^#\s]*)", line)
    if m: env[m.group(1)] = m.group(2)
BASE = f"https://mail.{env['BASE_DOMAIN']}"
# plugin id -> admin config (configSchema values)
CONFIG = {"drive": {"serverUrl": f"https://files.{env['BASE_DOMAIN']}", "signIn": False,   # keys are handed out: no "Connect" page here
                     "editorUrl": f"https://text.{env['BASE_DOMAIN']}",
        "drawUrl": f"https://draw.{env['BASE_DOMAIN']}",
                     "davUrl": f"https://dav.{env['BASE_DOMAIN']}"},   # no SFTP or FTP
          # Photos (bulwark-immich): each person's Immich key is handed out too.
          "photos": {"serverUrl": env.get("PHOTOS_URL") or f"https://photos.{env['BASE_DOMAIN']}"}}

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
# konbi: no "+" to add other apps (the rail and the top bar): the apps are the stack's.
if policy["features"].get("sidebarAppsEnabled") is not False:
    policy["features"]["sidebarAppsEnabled"] = False; changed.append("adding other apps off")
# The calendar's own tasks (kept by Stalwart) are on: a default, never over a person's own
# choice.
defaults = policy.setdefault("defaults", {})
for key in ("enableCalendarTasks", "showTasksOnCalendar"):
    if defaults.get(key) is not True: defaults[key] = True; changed.append(f"{key} on by default")
# Tasks are an app of their own, never one of the calendar's views: locked for everyone.
restrictions = policy.setdefault("restrictions", {})
tasks_app = {"locked": True, "value": True, "hidden": True}
if restrictions.get("showTasksApp") != tasks_app:
    restrictions["showTasksApp"] = tasks_app; changed.append("Tasks always an app of their own")
# Nobody writes to the account that fills the team address book: not in the directory.
hidden = policy.get("directoryHiddenLocalparts") or []
if not {"directory-sync", "backup-reader", "booking", "import-writer"} <= set(hidden):
    policy["directoryHiddenLocalparts"] = sorted({*hidden, "directory-sync", "backup-reader", "booking", "import-writer"}); changed.append("service accounts left out of the directory")
# The team sees when its people are busy (the calendar's Team page): each one's own calendar
# shares free/busy, without titles, with the team when they sign in.
calendars = (policy.get("organisation") or {}).get("calendars") or {}
if not calendars.get("freeBusyGroup"):
    group = f"{env.get('TEAM_NAME') or 'konbi'}@{env['MAIL_DOMAIN']}"
    policy.setdefault("organisation", {})["calendars"] = {**calendars, "freeBusyGroup": group}
    changed.append(f"free/busy shared with {group}")
if changed:
    call("PUT", "/api/admin/policy", policy)
    print("policy:", ", ".join(changed))

NEXT = os.environ.get("KONBI_PLUGINS") or os.path.join(HERE, "..", "..", "..", "konbi-bulwark", "plugins")   # the plugins live in konbi-bulwark/plugins
zips = (sys.argv[1:] or sorted(glob.glob(os.path.join(HERE, "..", "plugins", "*.zip")))
        or [os.path.join(NEXT, name, f"{name}.zip") for name in ("bulwark-sftpgo", "bulwark-immich", "bulwark-admin", "bulwark-account", "bulwark-vault", "bulwark-vpn", "bulwark-backup", "bulwark-news", "bulwark-chatto", "bulwark-weather", "bulwark-booking", "bulwark-tags", "bulwark-pomodoro", "bulwark-motsmeles", "bulwark-import")])
missing = [z for z in zips if not os.path.exists(z)]
if missing: sys.exit(f"missing: {', '.join(missing)} (put the plugins' zips in stack/plugins)")
def for_this_server(path):
    """The zip's bytes with the frame origins (the pages a plugin may embed) set to this
    server's own editors. A manifest carries the development server's; Bulwark's CSP lets a
    plugin frame only what the manifest names."""
    raw = open(path, "rb").read()
    with zipfile.ZipFile(io.BytesIO(raw)) as zin:
        manifest = json.loads(zin.read("manifest.json"))
        if "frameOrigins" not in manifest: return raw
        origins = [CONFIG[manifest["id"]][key] for key in ("editorUrl", "drawUrl") if CONFIG.get(manifest["id"], {}).get(key)]
        if not origins or manifest["frameOrigins"] == origins: return raw
        manifest["frameOrigins"] = origins
        out = io.BytesIO()
        with zipfile.ZipFile(out, "w", zipfile.ZIP_DEFLATED) as zout:
            for item in zin.infolist():
                zout.writestr(item, (json.dumps(manifest, indent=2, ensure_ascii=False) + "\n").encode() if item.filename == "manifest.json" else zin.read(item.filename))
        return out.getvalue()

for z in zips:
    boundary = uuid.uuid4().hex
    body = (f"--{boundary}\r\nContent-Disposition: form-data; name=\"file\"; filename=\"{os.path.basename(z)}\"\r\n"
            f"Content-Type: application/zip\r\n\r\n").encode() + for_this_server(z) + f"\r\n--{boundary}--\r\n".encode()
    res = call("POST", "/api/admin/plugins", body, f"multipart/form-data; boundary={boundary}")
    plugin = res.get("plugin", res)
    pid, version = plugin["id"], plugin.get("version")
    call("PATCH", "/api/admin/plugins", {"id": pid, "enabled": True, "forceEnabled": True})
    for key, value in CONFIG.get(pid, {}).items():
        call("PUT", f"/api/admin/plugins/{pid}/config", {"key": key, "value": value})
    print(f"plugin {pid} {version}: installed, enabled for everyone")

# Plugins set aside for now (wiki decisions 285, 286): their code stays in their repositories and their
# data in plugin storage, but they are turned off where an earlier release had installed them.
RETIRED = {"manager", "lists"}
# Plugins gone from konbi: uninstalled where an earlier release had installed them. Named one by one, so
# that a plugin an administrator added themselves is never touched. What people made with them stays
# (the events Events put in a calendar are the calendar's).
REMOVED = {"events"}
listed = call("GET", "/api/admin/plugins")
listed = listed.get("plugins", listed) if isinstance(listed, dict) else listed
for plugin in listed or []:
    if plugin.get("id") in REMOVED:
        call("DELETE", "/api/admin/plugins", {"id": plugin["id"]})
        print(f"plugin {plugin['id']}: uninstalled (no longer part of konbi)")
    elif plugin.get("id") in RETIRED and plugin.get("enabled"):
        call("PATCH", "/api/admin/plugins", {"id": plugin["id"], "enabled": False, "forceEnabled": False})
        print(f"plugin {plugin['id']}: turned off (set aside)")
