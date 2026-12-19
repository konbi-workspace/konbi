#!/usr/bin/env python3
"""The forge's tickets as tasks, one way: forge -> a "Forge" task list.

Runs on the mail server, as the user who holds ~/.konbi-claude/mail-password (the list is that
account's). Tickets are public, so no forge token is used. The work runs in a container of the
stack, which reaches Stalwart. A ticket owns the task's title, text, progress and due date; the
start date is left as it is.

On mail.konbi.cc (set up by hand):
- forge-tasks.service runs this file; forge-tasks.path starts it when ~/.konbi-claude/forge-hook/trigger
  changes, forge-tasks.timer once a day in case a call was missed;
- the container forge-hook (tools/forge-hook.py, on the stack's network, its /data is that folder, which
  holds the webhook's secret) touches the trigger on a signed call;
- extra/penpot.caddy sends https://penpot.<domain>/hooks/forge-tasks to it; konbi/infra's webhook calls that.
The list is shared with lip once, by CalDAV ACL (/dav/pal/lip@noreply.forge.konbi.cc/, read).
"""
import base64, json, os, subprocess, sys

REMOTE = r'''
import base64, datetime, json, sys, urllib.request
q = json.load(sys.stdin)
ME, READER, LIST = "claude@noreply.forge.konbi.cc", "lip@noreply.forge.konbi.cc", "Forge"
FORGE = "https://forge.konbi.cc/api/v1/repos/konbi/infra/issues?type=issues&limit=50"
USING = ["urn:ietf:params:jmap:core", "urn:ietf:params:jmap:calendars", "urn:ietf:params:jmap:principals"]
auth = "Basic " + base64.b64encode(f"{ME}:{q['password']}".encode()).decode()

def http(url, body=None, headers=None):
    r = urllib.request.Request(url, json.dumps(body).encode() if body else None, {"Content-Type": "application/json", **(headers or {})})
    return json.load(urllib.request.urlopen(r, timeout=30))

session = http("http://stalwart:8080/.well-known/jmap", headers={"Authorization": auth})
acc = session["primaryAccounts"]["urn:ietf:params:jmap:calendars"]

def call(method, **args):
    res = http("http://stalwart:8080/jmap/", {"using": USING, "methodCalls": [[method, {"accountId": acc, **args}, "0"]]}, {"Authorization": auth})
    name, out, _ = res["methodResponses"][0]
    bad = {k: out[k] for k in ("notCreated", "notUpdated") if out.get(k)}
    if name == "error" or bad:
        raise SystemExit(f"{method}: {bad or out}")
    return out

def assignee(issue):
    """The webmail shows one assignee: the ticket's first, as the task's attendee. No invitation is sent."""
    for person in (issue.get("assignees") or [])[:1]:
        return {"assignee": {"@type": "Participant", "name": person["login"], "calendarAddress": f"mailto:{person['login']}@konbi.cc", "roles": {"attendee": True}}}
    return None

def given(participants):
    return sorted(p.get("name") or "" for p in (participants or {}).values() if (p.get("roles") or {}).get("attendee"))

def wanted(issue):
    labels = {l["name"] for l in issue["labels"]}
    progress = "completed" if issue["state"] == "closed" else "in-process" if labels & {"en cours", "à essayer", "question"} else "needs-action"
    due = issue.get("due_date") or (issue.get("milestone") or {}).get("due_on")
    return {"title": f"#{issue['number']} {issue['title']}", "description": f"{issue['html_url']}\n\n{issue['body'][:2000]}".strip(),
            "progress": progress, "participants": assignee(issue), "due": due[:10] + "T00:00:00" if due else None, "showWithoutTime": True}

# Open tickets, and those closed in the last thirty days.
since = (datetime.datetime.now(datetime.timezone.utc) - datetime.timedelta(days=30)).strftime("%Y-%m-%dT%H:%M:%SZ")
issues = []
for query in ("&state=open", "&state=closed&since=" + since):
    page = 1
    while batch := http(f"{FORGE}{query}&page={page}"):
        issues += batch
        page += 1

lists = [c for c in call("Calendar/get", ids=None, properties=["id", "name", "shareWith"])["list"] if c["name"] == LIST]
cal = lists[0] if lists else {"id": call("Calendar/set", create={"f": {"name": LIST, "color": "#8839ef"}})["created"]["f"]["id"], "shareWith": {}}
# An ordinary account may not look others up: Principal/get then only lists itself.
reader = [p["id"] for p in call("Principal/get", ids=None)["list"] if (p.get("email") or "").lower() == READER]
if reader and reader[0] not in (cal.get("shareWith") or {}):
    call("Calendar/set", update={cal["id"]: {f"shareWith/{reader[0]}": {"mayReadFreeBusy": True, "mayReadItems": True}}})
    print("list shared with", READER)
elif not reader and not lists:
    print("list created but not shared:", READER, "is not visible to", ME)

ids = call("CalendarEvent/query", filter={"inCalendar": cal["id"]}, limit=1000)["ids"]
have = {t["uid"]: t for t in call("CalendarEvent/get", ids=ids, properties=["id", "uid", "title", "description", "progress", "due", "showWithoutTime", "participants"])["list"]} if ids else {}

create, update = {}, {}
for issue in issues:
    uid, new = f"forge-konbi-infra-{issue['number']}", wanted(issue)
    old = have.get(uid)
    if old is None:
        create[f"i{issue['number']}"] = {"@type": "Task", "uid": uid, "calendarIds": {cal["id"]: True}, **{k: v for k, v in new.items() if v is not None}}
    else:
        # The server leaves out what is at its default, and never returns showWithoutTime for a task.
        diff = {k: v for k, v in new.items() if k not in ("showWithoutTime", "participants") and (old.get(k) or (None if k == "due" else "needs-action" if k == "progress" else old.get(k))) != v}
        if given(old.get("participants")) != given(new["participants"]):
            diff["participants"] = new["participants"]
        if diff:
            update[old["id"]] = diff
if create or update:
    call("CalendarEvent/set", **({"create": create} if create else {}), **({"update": update} if update else {}))
    print(f"{datetime.datetime.now():%F %T} {len(create)} new, {len(update)} changed, of {len(issues)} tickets")
'''

password = open(os.path.expanduser("~/.konbi-claude/mail-password")).read().split()[-1]
code = base64.b64encode(REMOTE.encode()).decode()
sys.exit(subprocess.run(
    ["docker", "compose", "exec", "-T", "-w", "/app", "admin-service", "python", "-c", f"import base64; exec(base64.b64decode('{code}'))"],
    input=json.dumps({"password": password}), text=True, cwd=os.path.expanduser("~/konbi/stack")).returncode)
