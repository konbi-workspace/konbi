"""TALK's meetings (Jitsi): the address a member joins one at, with a token Jitsi's server
(Prosody) accepts, and the same address without it for guests, who wait for a member.

A chat room's meeting always has the same name, which can't be guessed from the room's.
Each person has the list of the last meetings they opened or made a link for, for TALK's
meetings page.
"""
import base64, hashlib, hmac, json, os, re, secrets, time, unicodedata
from chatto import Error
import accounts

KEPT = 30

URL = os.environ.get("MEET_URL", "").rstrip("/")
SECRET = os.environ.get("MEET_JWT_SECRET", "").encode()
HOURS = 12

def slug(text, limit=64):
    """A name Jitsi takes: small ASCII letters, digits and hyphens."""
    plain = unicodedata.normalize("NFKD", str(text or "")).encode("ascii", "ignore").decode().lower()
    return re.sub(r"[^a-z0-9]+", "-", plain).strip("-")[:limit]

def room_of(request):
    """room: a chat room's id, whose meeting it is. name: what the person typed, or the name in a
    meeting's link. Neither: a new meeting."""
    room, name = str(request.get("room") or ""), slug(request.get("name"))
    if room:
        name = name[:48]                                    # room for the mark below
        mark = hmac.new(SECRET, b"room:" + room.encode(), hashlib.sha256).hexdigest()[:10]
        return f"{name or 'salon'}-{mark}"
    return name or f"reunion-{secrets.token_hex(5)}"

def b64(raw): return base64.urlsafe_b64encode(raw).rstrip(b"=").decode()

def token(person, room, now=None):
    now = int(time.time() if now is None else now)
    claims = {"iss": "konbi", "aud": "konbi", "sub": "meet.jitsi", "room": room, "nbf": now - 60, "exp": now + HOURS * 3600,
              "context": {"user": {"id": person.uid, "name": person.name, "email": person.mail, "moderator": "true"}}}
    head = b64(json.dumps({"alg": "HS256", "typ": "JWT"}).encode()) + "." + b64(json.dumps(claims).encode())
    return head + "." + b64(hmac.new(SECRET, head.encode(), hashlib.sha256).digest())

def join(person, request):
    if not URL or len(SECRET) < 32: raise Error("meetings are not set up", 503)
    if not isinstance(request, dict): raise Error("bad request", 400)
    if request.get("about"): return {"url": URL}
    if request.get("history"): return {"meetings": history(person.uid)}
    if request.get("forget"):
        forget(person.uid, str(request["forget"]))
        return {"meetings": history(person.uid)}
    room = room_of(request)
    keep(person.uid, room, str(request.get("title") or "")[:120])
    answer = {"room": room, "invite": f"{URL}/{room}"}
    if request.get("link"): return answer                 # made to be sent, not entered
    return {**answer, "url": f"{URL}/{room}?jwt={token(person, room)}"}

def history(uid):
    return [{**m, "invite": f"{URL}/{m['room']}"} for m in accounts.read().get("meetings", {}).get(uid, [])]

def forget(uid, room):
    """Off the person's list only: the link goes on working."""
    with accounts.change() as state:
        mine = state.setdefault("meetings", {}).get(uid, [])
        state["meetings"][uid] = [m for m in mine if m["room"] != room]

def keep(uid, room, title, now=None):
    """Newest first, each meeting once, under the title it was first given."""
    with accounts.change() as state:
        mine = state.setdefault("meetings", {}).get(uid, [])
        known = next((m for m in mine if m["room"] == room), {})
        entry = {"room": room, "title": known.get("title") or title or room, "at": int(time.time() if now is None else now)}
        state["meetings"][uid] = [entry, *(m for m in mine if m["room"] != room)][:KEPT]
