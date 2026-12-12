"""Word of new Chat messages on people's phones and computers, while Chat is closed.

Chatto decides what deserves it (direct messages, mentions, replies, invitations, and each
person's own settings): this reads each person's notification list, and asks backup-service,
which may open their mail server's push subscriptions, to send a signal with no content.
Followed threads and reactions stay in the app, as Chatto's defaults have it."""
import json, os, time, urllib.request
import accounts, chatto, directory

URL = os.environ.get("CHAT_SIGNAL_URL", "http://backup-service:8000/chat-signal")
SECRET = os.environ.get("CHAT_SIGNAL_SECRET", "")
EVERY = int(os.environ.get("CHAT_SIGNAL_SECONDS", "8"))
APART = 25                                    # the relay takes one signal every 20 s per device
QUIET = ("reactionReceived", "followedThreadActivity")
LIST = "/api/connect/chatto.api.v1.NotificationService/ListNotificationOccurrences"

class Watch:
    """What one person has been told about. A notification counts when it is still unread a
    pass after it was first seen: what is read on an open screen rings nowhere. Those there
    at the first pass are old news."""
    def __init__(self): self.seen, self.waiting, self.last = None, set(), 0.0

    def due(self, occurrences, now):
        unread = {o["id"] for o in occurrences
                  if o.get("unread") and not any(k in (o.get("signal") or {}) for k in QUIET)}
        listed = {o["id"] for o in occurrences}
        if self.seen is None:
            self.seen = listed
            return False
        new = unread - self.seen
        ready = self.waiting & new
        if ready and now - self.last >= APART:
            self.seen = (self.seen & listed) | new
            self.waiting, self.last = set(), now
            return True
        self.seen &= listed
        self.waiting = new
        return False

def occurrences(uid):
    rec = accounts.record(uid)
    status, answer = chatto.api(LIST, {}, rec.get("token")) if rec.get("token") else (401, {})
    if status == 401:
        with accounts.locked(uid):
            token = accounts.access_token(uid, accounts.record(uid))
        status, answer = chatto.api(LIST, {}, token)
    if status != 200: raise chatto.Error(f"notifications: {status}")
    return answer.get("occurrences") or []

def signal(mail):
    request = urllib.request.Request(URL, json.dumps({"mail": mail}).encode(),
                                     {"Content-Type": "application/json", "X-Signal-Secret": SECRET})
    with urllib.request.urlopen(request, timeout=40) as r: return json.load(r)

def once(watches, now):
    for uid, rec in accounts.read()["people"].items():
        if uid == accounts.SERVICE or not rec.get("active", True): continue
        try:
            if not watches.setdefault(uid, Watch()).due(occurrences(uid), now): continue
            person = directory.lookup(uid)
            if person and person.member and person.mail: signal(person.mail)
        except Exception as e: accounts.log(f"chat signal {uid}: {type(e).__name__}: {str(e)[:100]}")

def loop():
    if len(SECRET) < 32: return accounts.log("chat signals off: CHAT_SIGNAL_SECRET is missing")
    watches = {}
    while True:
        time.sleep(EVERY)
        try: once(watches, time.monotonic())
        except Exception as e: accounts.log(f"chat signals: {type(e).__name__}: {str(e)[:100]}")
