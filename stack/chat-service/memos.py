"""TALK's memos (Memos): everyone with Chat has an account there, made on first use, and
the webmail's plugin proxy gets a token of theirs. Memos has no public address: the
webmail reaches it, nobody else. Someone who leaves has their account archived; what
they shared with the team stays.

State (with the other accounts'): memos = {uid: {"who": LLDAP's identifier, "password": ...,
"active": bool}}.
"""
import json, os, secrets, urllib.error, urllib.parse, urllib.request
import accounts, directory
from chatto import Error

URL = os.environ.get("MEMOS_URL", "http://memos:5230").rstrip("/")
ADMIN = "konbi-talk"                                        # this service's own account there
ADMIN_PASSWORD = os.environ.get("MEMOS_ADMIN_PASSWORD", "")
TOKEN = "webmail"                                           # the one token per person we keep

def api(method, path, body=None, token=None):
    request = urllib.request.Request(URL + path, method=method, data=None if body is None else json.dumps(body).encode(),
                                     headers={"Content-Type": "application/json", **({"Authorization": f"Bearer {token}"} if token else {})})
    try:
        with urllib.request.urlopen(request, timeout=15) as answer: return json.loads(answer.read() or b"{}")
    except urllib.error.HTTPError as e:
        # The status only: a body may repeat what was sent.
        raise Error(f"memos: {method} {path.split('?')[0]}: HTTP {e.code}", e.code)
    except (urllib.error.URLError, TimeoutError, ValueError) as e:
        raise Error(f"memos: unreachable ({type(e).__name__})", 502)

def sign_in(username, password):
    return api("POST", "/api/auth/signin", {"passwordCredentials": {"username": username, "password": password}})["accessToken"]

def admin():
    """A token of the service's account. On a new server, makes it (the first account is the
    administrator's) and closes registration."""
    if len(ADMIN_PASSWORD) < 24: raise Error("memos are not set up", 503)
    try:
        return sign_in(ADMIN, ADMIN_PASSWORD)
    except Error:
        api("POST", "/api/users", {"username": ADMIN, "password": ADMIN_PASSWORD, "role": "ADMIN"})
        token = sign_in(ADMIN, ADMIN_PASSWORD)
        api("PATCH", "/api/instance/settings/GENERAL?updateMask=general_setting",
            {"name": "instance/settings/GENERAL", "generalSetting": {"disallowUserRegistration": True}}, token)
        return token

def _put(uid, record):
    with accounts.change() as state: state.setdefault("memos", {})[uid] = record

def _find(uid, token):
    try: return api("GET", f"/api/users/{urllib.parse.quote(uid)}", token=token)
    except Error as e:
        if e.status != 404: raise
    return None

def _update(uid, token, **fields):
    mask = ",".join({"displayName": "display_name"}.get(k, k) for k in fields)
    api("PATCH", f"/api/users/{urllib.parse.quote(uid)}?updateMask={mask}", {"name": f"users/{uid}", **fields}, token)

def ensure(person):
    """The person's account and record, made or brought back as needed."""
    token, uid = admin(), person.uid
    record = accounts.read().get("memos", {}).get(uid)
    user = _find(uid, token)
    if user and record and record.get("who") and person.who and record["who"] != person.who:
        # The username is someone else's now: the earlier account gives it up.
        _update(uid, token, state="ARCHIVED", username=f"{uid[:20]}-left-{secrets.token_hex(3)}")
        user, record = None, None
    password = record["password"] if record else secrets.token_urlsafe(30)
    if not user:
        api("POST", "/api/users", {"username": uid, "password": password, "displayName": person.name[:60], "email": person.mail, "role": "USER"}, token)
    else:
        changes = {}
        if not record: changes["password"] = password       # the state was lost: take the account back
        if user.get("state") == "ARCHIVED": changes["state"] = "NORMAL"
        if user.get("displayName") != person.name[:60]: changes["displayName"] = person.name[:60]
        if changes: _update(uid, token, **changes)
    record = {"who": person.who, "password": password, "active": True}
    _put(uid, record)
    return record

def issue(uid, name=TOKEN):
    """A new token of the person's under this name (one per plugin that asks); the one given
    before under it stops working."""
    person = directory.lookup(uid)
    if not person or not person.member: raise Error("no access", 403)
    with accounts.locked(uid):
        record = ensure(person)
        session = sign_in(uid, record["password"])
        mine = f"/api/users/{urllib.parse.quote(uid)}/personalAccessTokens"
        for old in api("GET", mine, token=session).get("personalAccessTokens", []):
            if old.get("description") == name: api("DELETE", f"/api/{old['name']}", token=session)
        return api("POST", mine, {"parent": f"users/{uid}", "description": name}, session)["token"]

def sync_once():
    """Archives the accounts of those who no longer have Chat."""
    records = accounts.read().get("memos", {})
    leaving = [uid for uid, r in records.items() if r.get("active")]
    if not leaving: return
    here = directory.members()
    leaving = [uid for uid in leaving if uid not in here]
    if not leaving: return
    token = admin()
    for uid in leaving:
        with accounts.locked(uid):
            if _find(uid, token): _update(uid, token, state="ARCHIVED")
            _put(uid, {**records[uid], "active": False})
        accounts.log(f"memos account {uid}: archived")
