"""Sync with my devices (drive_service.py: /drive/sync...; Drive SPEC F33). Syncthing keeps
folders of a person's Drive identical on their devices.

One Syncthing for everybody, never public: only this module talks to its REST API, with the
key in SYNCTHING_API_KEY. The configuration of Syncthing is the only record:
  - a device is named "<uid>/<name>" and a folder is labelled "<uid>:<path in Drive>";
  - a folder is shared with its owner's devices and the server, nobody else's;
  - discovery, relays and NAT are off: devices connect to the server's address, which the
    page shows (SYNC_ADDRESS).
Old versions of replaced files are kept ("staggered", 30 days) in .stversions."""
import datetime, hashlib, json, os, re, time, urllib.error, urllib.request
import hooks, notes, places

URL = os.environ.get("SYNCTHING_URL", "http://syncthing:8384")
KEY = os.environ.get("SYNCTHING_API_KEY", "")
ADDRESS = os.environ.get("SYNC_ADDRESS", "")
ROOT = os.environ.get("SYNC_ROOT", "/srv/sftpgo")          # where Syncthing sees SFTPGo's files
MOST_FOLDERS, MOST_DEVICES = 10, 5
DEVICE_ID = re.compile(r"^[A-Z2-7]{7}(-[A-Z2-7]{7}){7}$")
UID = re.compile(r"^[A-Za-z0-9._-]{1,64}$")
HIDDEN = (".stfolder", ".stignore", ".stversions")
RESCAN = 600                                                # seconds between two counts of a person's space
_counted = {}
WINDOW = 600                                                # seconds a person looks for a device that added the server
_looking = {}

class Error(Exception):
    def __init__(self, status, code): super().__init__(code); self.status, self.code = status, code

def _st(method, path, body=None):
    """One call to Syncthing: (status, json or None)."""
    if not KEY: raise Error(503, "not available")
    req = urllib.request.Request(URL + path, method=method, headers={"X-API-Key": KEY, "Content-Type": "application/json"},
                                 data=json.dumps(body).encode() if body is not None else None)
    try:
        with urllib.request.urlopen(req, timeout=15) as r:
            raw = r.read(); return r.status, (json.loads(raw) if raw else None)
    except urllib.error.HTTPError as e:
        raw = e.read()
        try: return e.code, json.loads(raw)
        except ValueError: return e.code, None
    except OSError: raise Error(503, "not available")

def _ok(call):
    status, body = call
    if status >= 300: raise Error(502, "upstream")
    return body

def ensure():
    """Syncthing's options, as konbi wants them (every call: cheap, and a restart can't undo them)."""
    _ok(_st("PATCH", "/rest/config/options", {
        "globalAnnounceEnabled": False, "localAnnounceEnabled": False, "relaysEnabled": False, "natEnabled": False,
        "urAccepted": -1, "startBrowser": False, "crashReportingEnabled": False, "autoUpgradeIntervalH": 0,
        "listenAddresses": ["tcp://0.0.0.0:22000", "quic://0.0.0.0:22000"]}))

def me():
    return _ok(_st("GET", "/rest/system/status"))["myID"]

# --- the person's devices and folders, read from Syncthing -----------------------------------

def _mine(uid):
    devices = [d for d in _ok(_st("GET", "/rest/config/devices")) if d["name"].startswith(uid + "/")]
    folders = [f for f in _ok(_st("GET", "/rest/config/folders")) if f["label"].startswith(uid + ":")]
    return devices, folders

def _folder_id(uid, rel):
    return "konbi-" + hashlib.sha1(f"{uid}:{rel}".encode()).hexdigest()[:12]

def clean_path(vpath):
    p = places.normal(vpath)
    if not p or p == "/" or any(part.startswith(".") for part in p.split("/")): raise Error(400, "bad folder")
    return p

def conflicts(uid, vpath, most=500):
    """Files Syncthing kept apart because both sides changed them (counted, up to `most`)."""
    n = 0
    for _, _, files in os.walk(f"{hooks.HOME_ROOT}/{uid}{vpath}"):
        n += sum(".sync-conflict-" in f for f in files)
        if n >= most: return most
    return n

def look(uid):
    """The person starts looking for a device that has added the server (Syncthing keeps a list of
    unknown devices that tried to connect). Only this person sees what appears, for WINDOW seconds."""
    if not UID.match(uid): raise Error(403, "forbidden")
    _looking[uid] = time.time()
    return {"seconds": WINDOW}

def _seen(when):
    try: return datetime.datetime.fromisoformat(str(when).replace("Z", "+00:00")).timestamp()
    except ValueError: return 0

def candidates(uid):
    """Unknown devices that tried to connect since this person began looking: {id, name}. No address."""
    began = _looking.get(uid)
    if not began or time.time() - began > WINDOW: return []
    try: waiting = _ok(_st("GET", "/rest/cluster/pending/devices")) or {}
    except Error as e: notes.note("pending-devices", f"sync: Syncthing's waiting devices unavailable ({e})"); return []
    known = {d["deviceID"] for d in _ok(_st("GET", "/rest/config/devices"))}
    return [{"id": i, "name": str(v.get("name") or "")[:60].replace("/", " ")} for i, v in sorted(waiting.items())
            if i not in known and _seen(v.get("time")) >= began - 5]

def paths(uid):
    """The Drive paths of the person's synced folders, quickly (for the folder icons)."""
    return {"paths": sorted(f["label"][len(uid) + 1:] for f in _mine(uid)[1])}

def _folder_view(uid, f, connections):
    vpath = f["label"][len(uid) + 1:]
    try: st = _ok(_st("GET", f"/rest/db/status?folder={f['id']}"))
    except Error: st = {}
    total, need = st.get("globalBytes", 0), st.get("needBytes", 0)
    state = "paused" if f.get("paused") else st.get("state", "unknown")
    if state == "idle" and (st.get("errors") or 0): state = "error"
    if state == "idle" and need: state = "out of sync"
    return {"id": f["id"], "path": vpath, "state": state, "percent": 100 if not total else int(100 * (total - need) / total),
            "conflicts": conflicts(uid, vpath), "devices": len([d for d in f["devices"] if d["deviceID"] in connections["mine"]])}

def listing(uid):
    ensure()
    devices, folders = _mine(uid)
    conns = _ok(_st("GET", "/rest/system/connections"))["connections"]
    mine = {d["deviceID"] for d in devices}
    out = {"id": me(), "address": ADDRESS, "max_devices": MOST_DEVICES, "max_folders": MOST_FOLDERS,
           "devices": [{"id": d["deviceID"], "name": d["name"][len(uid) + 1:], "connected": bool(conns.get(d["deviceID"], {}).get("connected")),
                        "last_seen": conns.get(d["deviceID"], {}).get("at") if conns.get(d["deviceID"], {}).get("connected") else None} for d in devices],
           "folders": [_folder_view(uid, f, {"mine": mine}) for f in folders],
           "offers": offers(uid, devices), "looking": time.time() - _looking.get(uid, 0) <= WINDOW,
           "looked_for": int(time.time() - _looking[uid]) if time.time() - _looking.get(uid, 0) <= WINDOW else None, "candidates": candidates(uid)}
    _count_space(uid, out["folders"])
    return out

def _count_space(uid, folders):
    """The file server counts a person's space again from time to time, so what arrived by sync shows in the bar."""
    if not folders or time.time() - _counted.get(uid, 0) < RESCAN: return
    _counted[uid] = time.time()
    import connect
    try: connect.sftpgo("POST", f"/api/v2/quotas/users/{uid}/scan")
    except Exception as e: notes.note(("scan", uid), f"sync: recount of {uid}'s space failed ({type(e).__name__}: {e})")

# --- changes -------------------------------------------------------------------------------

def add_device(uid, body):
    if not UID.match(uid): raise Error(403, "forbidden")
    ident = str(body.get("id") or "").strip().upper().replace(" ", "")
    name = str(body.get("name") or "").strip()
    if not DEVICE_ID.match(ident): raise Error(400, "bad device id")
    if not name or len(name) > 60 or "/" in name or any(ord(c) < 32 for c in name): raise Error(400, "bad name")
    ensure()
    if ident == me(): raise Error(400, "bad device id")
    if any(d["deviceID"] == ident for d in _ok(_st("GET", "/rest/config/devices"))): raise Error(409, "device in use")
    devices, folders = _mine(uid)
    if len(devices) >= MOST_DEVICES: raise Error(400, "too many devices")
    _ok(_st("PUT", f"/rest/config/devices/{ident}", {"deviceID": ident, "name": f"{uid}/{name}", "addresses": ["dynamic"],
                                                    "autoAcceptFolders": False, "introducer": False, "paused": False}))
    try: _st("DELETE", f"/rest/cluster/pending/devices?device={ident}")      # it is no longer waiting
    except Error: pass
    for f in folders:                                       # a new device gets all the person's folders
        _ok(_st("PATCH", f"/rest/config/folders/{f['id']}", {"devices": f["devices"] + [{"deviceID": ident}]}))
    return {"id": ident, "name": name}

def remove_device(uid, ident):
    devices, folders = _mine(uid)
    if ident not in {d["deviceID"] for d in devices}: raise Error(404, "not found")
    for f in folders:
        _ok(_st("PATCH", f"/rest/config/folders/{f['id']}", {"devices": [d for d in f["devices"] if d["deviceID"] != ident]}))
    _ok(_st("DELETE", f"/rest/config/devices/{ident}"))

def _create(uid, vpath, fid, devices, folders):
    """Share a folder of the person's Drive, under this Syncthing folder ID, with their devices."""
    if len(folders) >= MOST_FOLDERS: raise Error(400, "too many folders")
    for f in folders:
        other = f["label"][len(uid) + 1:]
        if places.within(vpath, other) or places.within(other, vpath): raise Error(409, "folder overlaps")
    if any(f["id"] == fid for f in _ok(_st("GET", "/rest/config/folders"))): raise Error(409, "folder in use")
    _ok(_st("PUT", f"/rest/config/folders/{fid}", {
        "id": fid, "label": f"{uid}:{vpath}", "path": f"{ROOT}/data/{uid}{vpath}", "type": "sendreceive",
        "devices": [{"deviceID": me()}] + [{"deviceID": d["deviceID"]} for d in devices],
        "fsWatcherEnabled": True, "rescanIntervalS": 3600, "ignorePerms": True, "markerName": ".stfolder",
        "versioning": {"type": "staggered", "params": {"maxAge": str(30 * 86400)}, "cleanupIntervalS": 3600}}))
    return {"id": fid, "path": vpath}

def add_folder(uid, body):
    if not UID.match(uid): raise Error(403, "forbidden")
    vpath = clean_path(body.get("path"))
    if not places.own_folder(uid, vpath): raise Error(400, "not your own folder")
    ensure()
    devices, folders = _mine(uid)
    return _create(uid, vpath, _folder_id(uid, vpath), devices, folders)

FOLDER_ID = re.compile(r"^[A-Za-z0-9._-]{1,100}$")

def offers(uid, devices=None):
    """Folders the person's own devices offer to the server (Syncthing: pending folders): {id, label, device}.
    Only their own devices count, so nobody sees another person's offer."""
    mine = {d["deviceID"]: d["name"][len(uid) + 1:] for d in (devices if devices is not None else _mine(uid)[0])}
    if not mine: return []
    try: waiting = _ok(_st("GET", "/rest/cluster/pending/folders")) or {}
    except Error as e: notes.note("pending-folders", f"sync: Syncthing's offered folders unavailable ({e})"); return []
    have = {f["id"] for f in _ok(_st("GET", "/rest/config/folders"))}
    out = []
    for fid, v in sorted(waiting.items()):
        if fid in have or not FOLDER_ID.match(fid): continue
        for dev, o in (v.get("offeredBy") or {}).items():
            if dev in mine and not o.get("receiveEncrypted"): out.append({"id": fid, "label": str(o.get("label") or fid)[:80], "device": mine[dev], "device_id": dev}); break
    return out

def _child(label):
    name = re.sub(r"[\\/\x00-\x1f]+", " ", str(label)).strip().lstrip(".~ ").strip()[:80]
    return name or "Synced"

def accept_offer(uid, body):
    """Take a folder offered by one of the person's devices into the Drive folder `parent`, as a folder of its name."""
    if not UID.match(uid): raise Error(403, "forbidden")
    ensure()
    devices, folders = _mine(uid)
    fid = str(body.get("id") or "")
    found = next((o for o in offers(uid, devices) if o["id"] == fid), None)
    if not found: raise Error(404, "not found")
    parent = places.normal(body.get("parent") or "/")
    if not parent or any(part.startswith(".") for part in parent.split("/")) or not places.own_folder(uid, parent): raise Error(400, "not your own folder")
    vpath = (parent.rstrip("/") + "/" + _child(found["label"]))
    done = _create(uid, vpath, fid, devices, folders)
    try: _st("DELETE", f"/rest/cluster/pending/folders?folder={fid}&device={found['device_id']}")
    except Error: pass
    return done

def remove_folder(uid, fid):
    _, folders = _mine(uid)
    if fid not in {f["id"] for f in folders}: raise Error(404, "not found")
    _ok(_st("DELETE", f"/rest/config/folders/{fid}"))               # the files stay; so do the markers, hidden in Drive
