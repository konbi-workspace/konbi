#!/usr/bin/env python3
"""Made-up colleagues for trying the team views: three accounts in the team, each with two
weeks of events in their calendar, shared with the team. Their passwords are random, used
once here and kept nowhere. Run on the server, from the stack folder:
    python3 -I scripts/demo-team.py          # make them, or write their weeks again
    python3 -I scripts/demo-team.py remove   # delete the accounts
"""
import datetime, json, os, secrets, subprocess, sys

HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, HERE)
import importlib.util
spec = importlib.util.spec_from_file_location("seed", os.path.join(HERE, "seed-lldap.py"))
seed = importlib.util.module_from_spec(spec); spec.loader.exec_module(seed)

PEOPLE = [("camille.moreau", "Camille Moreau"), ("hugo.bernard", "Hugo Bernard"), ("ines.laurent", "Inès Laurent")]
# (weekday 0 = Monday, start hour, hours, title); hours 0: the whole day
WEEKS = {
    "camille.moreau": [(0, 9, 3, "Ouverture boutique"), (0, 14, 2, "Commande fournisseurs"), (1, 9, 8, "Boutique centre"),
                       (2, 10, 2, "Formation équipe"), (3, 9, 4, "Inventaire"), (4, 0, 0, "Congé")],
    "hugo.bernard": [(0, 11, 4, "Cuisine, service du midi"), (1, 11, 4, "Cuisine, service du midi"), (2, 0, 0, "Repos"),
                     (3, 17, 5, "Cuisine, service du soir"), (4, 11, 4, "Cuisine, service du midi"), (5, 17, 5, "Cuisine, service du soir")],
    "ines.laurent": [(0, 10, 1, "Rendez-vous banque"), (1, 14, 3, "Visite local franchise"), (2, 9, 2, "Facturation"),
                     (2, 15, 2, "Fournisseur boissons"), (4, 9, 3, "Point franchisés")],
}

# Runs inside a container on the stack's network; the passwords come on stdin.
JMAP = r'''
import base64, json, sys, urllib.request
data = json.load(sys.stdin)
USING = ["urn:ietf:params:jmap:core", "urn:ietf:params:jmap:calendars", "urn:ietf:params:jmap:principals"]
for person in data["people"]:
    auth = "Basic " + base64.b64encode(f"{person['mail']}:{person['password']}".encode()).decode()
    def get(url, body=None):
        req = urllib.request.Request(url, data=json.dumps(body).encode() if body else None, headers={"Authorization": auth, "Content-Type": "application/json"})
        return json.load(urllib.request.urlopen(req, timeout=30))
    session = get("http://stalwart:8080/.well-known/jmap")
    account = session["primaryAccounts"]["urn:ietf:params:jmap:calendars"]
    def call(method, args):
        name, answer, _ = get("http://stalwart:8080/jmap/", {"using": USING, "methodCalls": [[method, {"accountId": account, **args}, "0"]]})["methodResponses"][0]
        if name == "error": raise SystemExit(f"{method}: {answer}")
        return answer
    calendars = call("Calendar/get", {})["list"]
    calendar = next((c for c in calendars if c.get("isDefault")), calendars[0])["id"]
    team = next((p["id"] for p in call("Principal/get", {"ids": None})["list"] if (p.get("email") or "").lower() == data["team"]), None)
    if not team: raise SystemExit("the team is not among their principals")
    share = {"mayReadFreeBusy": True, "mayReadItems": True}
    out = call("Calendar/set", {"update": {calendar: {f"shareWith/{team}": share}}})
    if out.get("notUpdated"): raise SystemExit(f"share: {out['notUpdated']}")
    old = call("CalendarEvent/query", {"filter": {"inCalendar": calendar}, "limit": 200})["ids"]
    new = {f"e{i}": {"@type": "Event", "calendarIds": {calendar: True}, "title": e["title"], "start": e["start"], "duration": e["duration"],
                     **({"showWithoutTime": True} if e["allDay"] else {"timeZone": "Europe/Paris"})} for i, e in enumerate(person["events"])}
    out = call("CalendarEvent/set", {"destroy": old, "create": new})
    if out.get("notCreated"): raise SystemExit(f"events: {out['notCreated']}")
    print(f"{person['mail']}: {len(out.get('created') or {})} events, calendar shared with the team")
'''

def main():
    env = seed.read_env()
    mail, team = env["MAIL_DOMAIN"], seed.team_name(env)
    token = seed.http("/auth/simple/login", {"username": "admin", "password": env["LLDAP_ADMIN_PASSWORD"]})["token"]
    def gql(query, **variables):
        r = seed.http("/api/graphql", {"query": query, "variables": variables}, token)
        if r.get("errors"): raise RuntimeError(json.dumps(r["errors"]))
        return r["data"]
    users = {u["id"] for u in gql("{ users { id } }")["users"]}
    if sys.argv[1:] == ["remove"]:
        for uid, _ in PEOPLE:
            if uid in users: gql("mutation($u: String!) { deleteUser(userId: $u) { ok } }", u=uid); print(f"{uid}: deleted")
        return
    groups = {g["displayName"]: g["id"] for g in gql("{ groups { id displayName } }")["groups"]}
    today = datetime.date.today()
    monday = today - datetime.timedelta(today.weekday()) + datetime.timedelta(7 if today.weekday() > 4 else 0)
    people = []
    for uid, name in PEOPLE:
        if uid not in users:
            gql("mutation($u: CreateUserInput!) { createUser(user: $u) { id } }", u={"id": uid, "email": f"{uid}@{mail}", "displayName": name})
        current = {g["displayName"] for g in gql("query($i: String!) { user(userId: $i) { groups { displayName } } }", i=uid)["user"]["groups"]}
        for g in ("mail", "files", team):
            if g not in current: gql("mutation($u: String!, $g: Int!) { addUserToGroup(userId: $u, groupId: $g) { ok } }", u=uid, g=groups[g])
        password = secrets.token_urlsafe(24)
        subprocess.run(["docker", "compose", "exec", "-T", "lldap", "/app/lldap_set_password", "--base-url", "http://localhost:17170",
                        "--admin-username", "admin", "--admin-password", env["LLDAP_ADMIN_PASSWORD"], "--username", uid, "--password", password],
                       check=True, cwd=os.path.join(HERE, ".."), stdout=subprocess.DEVNULL)
        events = []
        for week in (0, 1):
            for day, hour, hours, title in WEEKS[uid]:
                date = monday + datetime.timedelta(7 * week + day)
                events.append({"title": title, "start": f"{date}T{hour:02d}:00:00", "duration": f"PT{hours}H" if hours else "P1D", "allDay": not hours})
        people.append({"mail": f"{uid}@{mail}", "password": password, "events": events})
    subprocess.run(["docker", "compose", "exec", "-T", "sftpgo-hooks", "python", "-c", JMAP],
                   input=json.dumps({"team": f"{team}@{mail}", "people": people}), text=True, check=True, cwd=os.path.join(HERE, ".."))

if __name__ == "__main__":
    main()
