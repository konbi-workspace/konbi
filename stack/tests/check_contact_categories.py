"""Live check of projects as contact categories on the dev stack (wiki decision 100): a
project's contacts carry its name as a category in each member's address book; putting it on
or taking it off a card changes the project; rename and archive. Makes cards for alice and
bob and a project, and removes them all.
  docker compose exec -T sftpgo-hooks python3 - < tests/check_contact_categories.py"""
import json, sys, time, urllib.parse, urllib.request, uuid
sys.path.insert(0, "/app")
import caldav_tokens as ct, connect, contact_categories as cc, hooks, projects as pr, vikunja_connect as vc

STAMP = int(time.time()); NAME = f"Check contacts {STAMP}"; NEW = f"Check renamed {STAMP}"
CLAIRE, MARC = f"claire-{STAMP}@example.org", f"marc-{STAMP}@example.org"
KEY = ct.issue_for("projects")("alice", hooks.lookup("alice"))
ok, made = {}, []

def api(method, path, body=None):
    req = urllib.request.Request("http://127.0.0.1:8004" + path, method=method, data=body and json.dumps(body).encode(),
                                 headers={"Authorization": "Bearer " + KEY, "Content-Type": "application/json"})
    with urllib.request.urlopen(req, timeout=60) as r: return json.load(r)

def card(uid, email, *words):
    book = cc.AddressBook(uid)
    books = book._call("AddressBook/get")["list"]
    home = next((b for b in books if b.get("isDefault")), books[0])["id"]
    item = {"@type": "Card", "version": "1.0", "uid": f"urn:uuid:{uuid.uuid4()}", "addressBookIds": {home: True},
            "name": {"full": email.split("-")[0].title()}, "emails": {"work": {"address": email}}, "keywords": {w: True for w in words}}
    ident = book._call("ContactCard/set", create={"new": item})["created"]["new"]["id"]
    made.append((uid, ident)); return ident

def words(uid, ident): return cc.AddressBook(uid).cards()[ident]["keywords"]
def listed(): return {c["email"] for c in api("GET", "/projects/" + p["slug"])["contacts"]}

def wait(what, seconds=150):
    for _ in range(seconds // 3):
        if what(): return True
        time.sleep(3)
    return False

p = None
try:
    a_claire, a_marc, b_claire = card("alice", CLAIRE), card("alice", MARC, "Client"), card("bob", CLAIRE)
    p = api("POST", "/projects", {"name": NAME, "ref": "", "members": ["bob"]})
    path = "/projects/" + p["slug"]
    api("PUT", path + "/contacts", {"contacts": [{"email": CLAIRE, "name": "Claire", "role": "Client"}]})
    ok["a contact gets the category, at once"] = wait(lambda: NAME in words("alice", a_claire), 30)
    ok["for each member"] = wait(lambda: NAME in words("bob", b_claire), 30)
    ok["others don't"] = words("alice", a_marc) == {"Client"}
    cc.AddressBook("alice").set_keywords({a_marc: {"Client", NAME}})
    ok["category put on: into the project"] = wait(lambda: MARC in listed())
    cc.AddressBook("alice").set_keywords({a_claire: set()})
    ok["category taken off: out of the project"] = wait(lambda: CLAIRE not in listed())
    ok["and off the others' cards"] = wait(lambda: NAME not in words("bob", b_claire))
    later = card("bob", MARC)
    ok["a card made later gets it"] = wait(lambda: NAME in words("bob", later))
    api("PUT", path + "/settings", {"name": NEW, "ref": ""})
    ok["renamed with the project"] = wait(lambda: words("alice", a_marc) == {"Client", NEW} and words("bob", later) == {NEW})
    ok["the contact stays through a rename"] = MARC in listed()
    api("PUT", path + "/contacts", {"contacts": []})
    ok["removed in Projects: category off, others kept"] = wait(lambda: words("alice", a_marc) == {"Client"} and words("bob", later) == set(), 40)
    api("PUT", path + "/contacts", {"contacts": [{"email": MARC, "name": "Marc", "role": ""}]})
    wait(lambda: NEW in words("alice", a_marc), 40)
    api("PUT", path + "/status", {"status": "archived"})
    time.sleep(cc.EVERY + 15)
    ok["archived: kept as it is"] = NEW in words("alice", a_marc) and MARC in listed()
finally:
    if p:
        g = next((x for x in pr.all_projects() if x["slug"] == p["slug"]), None)
        if g:
            if g.get("tasks"): vc.vk("DELETE", f"/projects/{g['tasks']}", token=vc.service_jwt(vc.load()))
            pr.gql("mutation($g: Int!) { deleteGroup(groupId: $g) { ok } }", g=g["id"])
            time.sleep(70)
            for n in (NAME, g["name"]): connect.sftpgo("DELETE", "/api/v2/folders/" + urllib.parse.quote(f"group-{n}"))
    for uid, ident in made: cc.AddressBook(uid)._call("ContactCard/set", destroy=[ident])
for name, passed in ok.items(): print("PASS" if passed else "FAIL", name)
print("contact categories ok:", len(ok) == 11 and all(ok.values()))
sys.exit(0 if len(ok) == 11 and all(ok.values()) else 1)
