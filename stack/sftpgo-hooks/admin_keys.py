"""The Admin app's key for one administrator (provision.py, "admin/service"). Written here,
read by admin_service.py in its own container (the state volume, read-only there)."""
import json, os, re, secrets, threading
import notes

ORIGIN = "http://admin-service:8005"
PURPOSE = "admin"
ACCOUNT = "account"     # the Password page's key: one's own password, nothing else
GAMES = "games"         # the word search's key: the daily ranking, nothing else
MOVIES = "movies"       # the Events app's key: the week's films, nothing else

def issue_account(uid, info): return issue(uid, info, ACCOUNT)
def issue_movies(uid, info): return issue(uid, info, MOVIES)
def issue_games(uid, info): return issue(uid, info, GAMES)
KEYS = os.path.join(os.environ.get("STATE_DIR", "/state"), "admin-keys.json")
_lock = threading.Lock()

def _load():
    return notes.read_json(KEYS, {})

def issue(uid, info, purpose=PURPOSE):
    """A fresh key for uid; their older one of this purpose stops working."""
    key = secrets.token_urlsafe(32)
    tag = f"{uid}|{purpose}"
    with _lock:
        d = {k: v for k, v in _load().items() if v != tag}
        d[key] = tag
        tmp = KEYS + ".tmp"
        with open(os.open(tmp, os.O_WRONLY | os.O_CREAT | os.O_TRUNC, 0o644), "w") as f: json.dump(d, f)
        os.replace(tmp, KEYS)
    return key
