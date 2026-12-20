"""Appointments: the owner's types and address, taking one, cancelling one."""
import base64, hashlib, hmac, json, os, re, secrets, time
from datetime import datetime, timedelta
import mail, slots, store

MEET_URL = os.environ.get("MEET_URL", "").rstrip("/")
MEET_SECRET = os.environ.get("MEET_JWT_SECRET", "").encode()
PUBLIC = os.environ.get("BOOKING_PUBLIC_URL", "").rstrip("/")       # https://mail.<domain>/rdv
PER_GUEST = 3                        # appointments ahead with one person, per address
PER_DAY = 20                         # appointments a person can receive in a day
EMAIL_RE = re.compile(r"^[^@\s<>,;:\"()\[\]\\]{1,64}@[A-Za-z0-9.-]{1,190}\.[A-Za-z]{2,24}$")

def calendar_of(address):                       # replaced in tests
    import stalwart
    return stalwart.Calendar(address)

class Refused(Exception):
    """code: taken | email | name | limit | gone."""
    def __init__(self, code): super().__init__(code); self.code = code

TEXT = {
    "en": {"guest": "Appointment confirmed: {title} with {owner}", "guest.body": "Your appointment with {owner} is booked.\n\n{title}\n{when}\n{where}\nTo cancel it: {cancel}\n",
           "owner": "New appointment: {title} — {name}", "owner.body": "{name} <{email}> booked an appointment.\n\n{title}\n{when}\n{where}{note}\nIt is in your calendar. To cancel it: the Appointments page of your webmail.\n",
           "cancelled": "Appointment cancelled: {title}", "cancelled.body": "This appointment is cancelled.\n\n{title}\n{when}\n", "meet": "Video meeting: {url}\n", "place": "Place: {place}\n", "note": "Their message:\n{note}\n"},
    "fr": {"guest": "Rendez-vous confirmé : {title} avec {owner}", "guest.body": "Votre rendez-vous avec {owner} est réservé.\n\n{title}\n{when}\n{where}\nPour l'annuler : {cancel}\n",
           "owner": "Nouveau rendez-vous : {title} — {name}", "owner.body": "{name} <{email}> a pris rendez-vous.\n\n{title}\n{when}\n{where}{note}\nIl est dans votre agenda. Pour l'annuler : la page Rendez-vous de votre webmail.\n",
           "cancelled": "Rendez-vous annulé : {title}", "cancelled.body": "Ce rendez-vous est annulé.\n\n{title}\n{when}\n", "meet": "Visio : {url}\n", "place": "Lieu : {place}\n", "note": "Son message :\n{note}\n"},
    "de": {"guest": "Termin bestätigt: {title} mit {owner}", "guest.body": "Ihr Termin mit {owner} ist gebucht.\n\n{title}\n{when}\n{where}\nAbsagen: {cancel}\n",
           "owner": "Neuer Termin: {title} — {name}", "owner.body": "{name} <{email}> hat einen Termin gebucht.\n\n{title}\n{when}\n{where}{note}\nEr steht in Ihrem Kalender. Absagen: auf der Seite Termine in Ihrem Webmail.\n",
           "cancelled": "Termin abgesagt: {title}", "cancelled.body": "Dieser Termin ist abgesagt.\n\n{title}\n{when}\n", "meet": "Videotreffen: {url}\n", "place": "Ort: {place}\n", "note": "Nachricht:\n{note}\n"},
}
DAYS = {"en": "Monday Tuesday Wednesday Thursday Friday Saturday Sunday".split(), "fr": "lundi mardi mercredi jeudi vendredi samedi dimanche".split(), "de": "Montag Dienstag Mittwoch Donnerstag Freitag Samstag Sonntag".split()}
MONTHS = {"en": "January February March April May June July August September October November December".split(), "fr": "janvier février mars avril mai juin juillet août septembre octobre novembre décembre".split(), "de": "Januar Februar März April Mai Juni Juli August September Oktober November Dezember".split()}

def language(code):
    code = str(code or "")[:2].lower()
    return code if code in TEXT else "en"

def day_name(date, lang):
    day, month = DAYS[lang][date.weekday()], MONTHS[lang][date.month - 1]
    return {"en": f"{day}, {date.day} {month}", "fr": f"{day} {date.day} {month}", "de": f"{day}, {date.day}. {month}"}[lang]

def when(start, zone_name, lang):
    local = start.astimezone(slots.ZoneInfo(zone_name))
    return f"{day_name(local, lang)} {local.year}, {local:%H:%M} ({zone_name})"

# ── The owner ────────────────────────────────────────────────

def owner(person, request=None):
    """The person's entry, made on their first visit; their name, address, zone and language kept current."""
    with store.change() as state:
        mine = state["people"].get(person.uid)
        if not mine:
            mine = state["people"][person.uid] = {"handle": new_handle(person.uid), "zone": "Europe/Paris", "lang": "en", "types": []}
        mine["name"], mine["mail"] = person.name, person.mail
        if request and request.get("zone"): mine["zone"] = slots.zone(request["zone"])
        if request and request.get("lang"): mine["lang"] = language(request["lang"])
        return mine

def new_handle(uid):
    """Readable, and not to be guessed from the person's name."""
    return f"{re.sub(r'[^a-z0-9]+', '-', uid).strip('-')[:24]}-{secrets.token_hex(4)}"

def view(person, now):
    mine = owner(person)
    ahead = [b for b in store.read()["bookings"] if b["uid"] == person.uid and b["end"] > now.timestamp()]
    return {"link": f"{PUBLIC}/{mine['handle']}", "zone": mine["zone"], "types": mine["types"], "meetings": bool(MEET_URL and len(MEET_SECRET) >= 32),
            "bookings": [{k: b.get(k, "") for k in ("token", "title", "start", "end", "name", "email", "note", "room")} for b in sorted(ahead, key=lambda b: b["start"])]}

def save_types(person, raw):
    if not isinstance(raw, list) or len(raw) > slots.MAX_TYPES: raise slots.Bad("types")
    taken, kept = set(), []
    for item in raw:
        kind = slots.clean_type(item, taken)
        kind["id"] = kind["id"] or secrets.token_hex(4)
        taken.add(kind["id"]); kept.append(kind)
    owner(person)
    with store.change() as state: state["people"][person.uid]["types"] = kept

def renew(person):
    owner(person)
    with store.change() as state: state["people"][person.uid]["handle"] = new_handle(person.uid)

# ── The meeting ──────────────────────────────────────────────

def join(person, token, now=None):
    """The person's own way into an appointment's meeting, as a member (chat-service/meet.py's token)."""
    found = next((b for b in store.read()["bookings"] if b["token"] == token and b["uid"] == person.uid), None)
    if not found or not found.get("room"): raise Refused("gone")
    now = int(time.time() if now is None else now)
    claims = {"iss": "konbi", "aud": "konbi", "sub": "meet.jitsi", "room": found["room"], "nbf": now - 60, "exp": now + 12 * 3600,
              "context": {"user": {"id": person.uid, "name": person.name, "email": person.mail, "moderator": "true"}}}
    b64 = lambda raw: base64.urlsafe_b64encode(raw).rstrip(b"=").decode()
    head = b64(json.dumps({"alg": "HS256", "typ": "JWT"}).encode()) + "." + b64(json.dumps(claims).encode())
    jwt = head + "." + b64(hmac.new(MEET_SECRET, head.encode(), hashlib.sha256).digest())
    invite = f"{MEET_URL}/{found['room']}"
    return {"url": f"{invite}?jwt={jwt}", "invite": invite, "title": found["title"]}

# ── The guest ────────────────────────────────────────────────

def public(handle):
    """(uid, entry) of the public address, or None."""
    return next(((uid, p) for uid, p in store.read()["people"].items() if p["handle"] == handle), None)

def offered(entry, kind, now, calendar=None):
    starts = slots.candidates(kind, entry["zone"], now)
    if not starts: return []
    calendar = calendar or calendar_of(entry["mail"])
    first, last = slots.window(now)
    return slots.free(starts, kind["minutes"], calendar.busy(first, last + timedelta(days=1)))

def take(uid, entry, kind, at, name, email, note, lang, now):
    """Books the start `at` (epoch seconds) if it is still free. Answers the appointment."""
    name = " ".join(str(name or "").split())[:80]
    email = str(email or "").strip()
    note = str(note or "").replace("\r", "").strip()[:500]
    if not name: raise Refused("name")
    if not EMAIL_RE.match(email): raise Refused("email")
    with store.LOCK:                                      # two guests, one slot: one gets it
        ahead = [b for b in store.read()["bookings"] if b["uid"] == uid]
        if sum(1 for b in ahead if b["email"].lower() == email.lower() and b["end"] > now.timestamp()) >= PER_GUEST: raise Refused("limit")
        if sum(1 for b in ahead if b["created"] > now.timestamp() - 86400) >= PER_DAY: raise Refused("limit")
        calendar = calendar_of(entry["mail"])
        start = next((s for s in offered(entry, kind, now, calendar) if str(int(s.timestamp())) == str(at)), None)
        if not start: raise Refused("taken")
        token = secrets.token_urlsafe(24)
        room = f"rdv-{secrets.token_hex(8)}" if kind["meeting"] and MEET_URL else ""
        where = f"{MEET_URL}/{room}" if room else kind["place"]
        local = start.astimezone(slots.ZoneInfo(entry["zone"]))
        event = {"title": f"{kind['title']} — {name}", "start": local.strftime("%Y-%m-%dT%H:%M:%S"), "timeZone": entry["zone"],
                 "duration": f"PT{kind['minutes']}M", "description": "\n".join(filter(None, [f"{name} <{email}>", where, note]))}
        if room: event["virtualLocations"] = {"v": {"@type": "VirtualLocation", "uri": where, "name": "Jitsi"}}
        elif kind["place"]: event["locations"] = {"l": {"@type": "Location", "name": kind["place"]}}
        booked = {"token": token, "uid": uid, "title": kind["title"], "start": int(start.timestamp()),
                  "end": int(start.timestamp()) + kind["minutes"] * 60, "name": name, "email": email, "note": note,
                  "room": room, "place": "" if room else kind["place"], "lang": lang, "created": int(now.timestamp()),
                  "event": calendar.add(event)}
        with store.change() as state:
            old = now.timestamp() - 30 * 86400             # past appointments are forgotten after a month
            state["bookings"] = [b for b in state["bookings"] if b["end"] > old] + [booked]
    tell(entry, booked)
    return booked

def where_line(booked, lang):
    if booked.get("room"): return TEXT[lang]["meet"].format(url=f"{MEET_URL}/{booked['room']}")
    return TEXT[lang]["place"].format(place=booked["place"]) if booked.get("place") else ""

def messages(entry, booked, cancelled=False):
    """[(to, subject, text, ics, reply_to)] for the guest and the owner."""
    start, end = (datetime.fromtimestamp(booked[k], slots.UTC) for k in ("start", "end"))
    where = f"{MEET_URL}/{booked['room']}" if booked.get("room") else booked.get("place", "")
    calendar = mail.ics(f"{booked['token'][:16]}@konbi-booking", start, end, f"{booked['title']} — {entry['name']}", where, cancelled)
    out = []
    for to, lang, reply_to, kind in ((booked["email"], booked["lang"], entry["mail"], "guest"), (entry["mail"], entry["lang"], booked["email"], "owner")):
        text = TEXT[lang]
        values = {"title": booked["title"], "owner": entry["name"], "name": booked["name"], "email": booked["email"],
                  "when": when(start, entry["zone"], lang), "where": where_line(booked, lang),
                  "note": text["note"].format(note=booked["note"]) if booked["note"] else "",
                  "cancel": f"{PUBLIC}/c/{booked['token']}"}
        key = "cancelled" if cancelled else kind
        out.append((to, text[key].format(**values), text[key + ".body"].format(**values), calendar, reply_to))
    return out

def tell(entry, booked, cancelled=False):
    """The appointment stands even if a message can't be sent: it is in the calendar."""
    for to, subject, text, calendar, reply_to in messages(entry, booked, cancelled):
        try: mail.send(to, subject, text, calendar, reply_to, cancelled)
        except Exception as e: print(f"booking: mail not sent: {type(e).__name__}: {str(e)[:200]}", flush=True)

def by_token(token):
    state = store.read()
    booked = next((b for b in state["bookings"] if hmac.compare_digest(b["token"], str(token))), None)
    return (booked, state["people"].get(booked["uid"])) if booked else (None, None)

def cancel(token, uid=None):
    """By the guest (the token is theirs) or by the owner (uid)."""
    with store.LOCK:
        booked, entry = by_token(token)
        if not booked or not entry or (uid and booked["uid"] != uid): raise Refused("gone")
        calendar_of(entry["mail"]).remove(booked["event"])
        with store.change() as state: state["bookings"] = [b for b in state["bookings"] if b["token"] != booked["token"]]
    tell(entry, booked, cancelled=True)
    return booked
