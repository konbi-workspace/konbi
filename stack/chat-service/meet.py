"""TALK's meetings (Jitsi): the address a member joins one at, with a token Jitsi's server
(Prosody) accepts, and the same address without it for guests, who wait for a member.

A chat room's meeting always has the same name, which can't be guessed from the room's.
"""
import base64, hashlib, hmac, json, os, re, secrets, time, unicodedata
from chatto import Error

URL = os.environ.get("MEET_URL", "").rstrip("/")
SECRET = os.environ.get("MEET_JWT_SECRET", "").encode()
HOURS = 12

def slug(text):
    """A name Jitsi takes: small ASCII letters, digits and hyphens."""
    plain = unicodedata.normalize("NFKD", str(text or "")).encode("ascii", "ignore").decode().lower()
    return re.sub(r"[^a-z0-9]+", "-", plain).strip("-")[:48]

def room_of(request):
    """room: a chat room's id, whose meeting it is. name: what the person typed, or the name in a
    meeting's link. Neither: a new meeting."""
    room, name = str(request.get("room") or ""), slug(request.get("name"))
    if room:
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
    room = room_of(request)
    return {"room": room, "invite": f"{URL}/{room}", "url": f"{URL}/{room}?jwt={token(person, room)}"}
