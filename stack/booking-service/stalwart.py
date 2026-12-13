"""A person's calendar, through Stalwart's JMAP as that person: booking@ has the permission
`impersonate` (scripts/setup-stalwart.sh). Only two things are done with it: ask when the
person is busy (no event is read), and add or remove an appointment's event."""
import base64, json, os, urllib.request
from datetime import datetime, timezone

URL = os.environ.get("STALWART_URL", "http://stalwart:8080")
CORE, CAL = "urn:ietf:params:jmap:core", "urn:ietf:params:jmap:calendars"
PRINCIPALS = "urn:ietf:params:jmap:principals"
USING = [CORE, CAL, PRINCIPALS, PRINCIPALS + ":availability"]

class Calendar:
    def __init__(self, mail):
        reader = f"booking@{os.environ.get('MAIL_DOMAIN', '')}"
        login = f"{mail}%{reader}:{os.environ.get('BOOKING_MAIL_PASSWORD', '')}"
        self.auth = "Basic " + base64.b64encode(login.encode()).decode()
        session = self._request("/jmap/session")
        self.account = session["primaryAccounts"][CAL]
        own = session["accounts"][self.account]["accountCapabilities"].get(PRINCIPALS) or {}
        self.principal = own.get("currentUserPrincipalId") or self.account

    def _request(self, path, body=None):
        request = urllib.request.Request(URL + path, json.dumps(body).encode() if body else None,
                                         {"Authorization": self.auth, "Content-Type": "application/json"})
        with urllib.request.urlopen(request, timeout=30) as response:
            return json.load(response)

    def _call(self, method, args):
        name, result, _ = self._request("/jmap/", {"using": USING, "methodCalls": [[method, {"accountId": self.account, **args}, "0"]]})["methodResponses"][0]
        if name != method: raise RuntimeError(f"{method}: {result.get('type')}")
        return result

    def busy(self, start, end):
        """[(start, end)] of everything that takes the person's time between the two."""
        stamp = lambda t: t.strftime("%Y-%m-%dT%H:%M:%SZ")
        parse = lambda s: datetime.strptime(s[:19], "%Y-%m-%dT%H:%M:%S").replace(tzinfo=timezone.utc)
        found = self._call("Principal/getAvailability", {"id": self.principal, "utcStart": stamp(start), "utcEnd": stamp(end)})
        return [(parse(p["utcStart"]), parse(p["utcEnd"])) for p in found.get("list", [])]

    def add(self, event):
        calendars = self._call("Calendar/get", {"ids": None, "properties": ["id", "isDefault"]})["list"]
        home = next((c for c in calendars if c.get("isDefault")), calendars[0])["id"]
        made = self._call("CalendarEvent/set", {"create": {"e": {"@type": "Event", "calendarIds": {home: True}, **event}}})
        if not made.get("created"): raise RuntimeError(f"event: {made.get('notCreated')}")
        return made["created"]["e"]["id"]

    def remove(self, event_id):
        self._call("CalendarEvent/set", {"destroy": [event_id]})
