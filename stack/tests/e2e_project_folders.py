"""A project from a Drive folder, and what a project email brings to it (wiki decision 57).

alice opens a folder of her own in Drive and clicks "Create project"; the folder is moved
into the team folder and the project follows. An email from bob quoting the reference joins
the project by itself; saving its attachment opens on the project's folder, "Make a task"
puts the task in the project's list, and "Add to calendar" makes an event in the project.
The AI isn't needed. Needs LLDAP_PROJECTS_PASSWORD, to delete the project's group at the end.
Usage: python e2e_project_folders.py"""
import base64, datetime as dt, json, os, re, smtplib, ssl, sys, time, urllib.parse, urllib.request
from email.message import EmailMessage
from playwright.sync_api import sync_playwright
sys.path.insert(0, "/tests")
import e2e_plugin
from e2e_plugin import sign_in, D, PW
from e2e_page import page_frame

e2e_plugin.USER = USER = "alice"
ok = {}
STAMP = int(time.time())
TOP, NAME, REF = f"E2E link {STAMP}", f"E2E client {STAMP}", f"LNK-{STAMP}"
HOME, MOVED = f"{TOP}/{NAME}", f"konbi/{NAME} moved"
ATTACHMENT, SUBJECT = f"plan {STAMP}.txt", f"Plan {REF}"
TASK, EVENT = f"E2E task {STAMP}", f"E2E event {STAMP}"
AUTH = {"Authorization": "Basic " + base64.b64encode(f"{USER}:{PW}".encode()).decode()}

def url(path): return f"https://dav.{D}/" + urllib.parse.quote(path)

def dav(path, method="HEAD", data=None, **headers):
    r = urllib.request.Request(url(path), method=method, headers={**AUTH, **headers}, data=data)
    try: return urllib.request.urlopen(r, timeout=30).status
    except urllib.error.HTTPError as e: return e.code

def until(fn, t=30, page=None):
    for _ in range(t * 4):
        try:
            if fn(): return True
        except Exception: pass
        page.wait_for_timeout(250)
    return False

def lldap(query, variables):
    def post(path, body, headers={}):
        r = urllib.request.Request("http://lldap:17170" + path, data=json.dumps(body).encode(), headers={"Content-Type": "application/json", **headers})
        return json.load(urllib.request.urlopen(r, timeout=20))
    token = post("/auth/simple/login", {"username": "konbi-projects", "password": os.environ["LLDAP_PROJECTS_PASSWORD"]})["token"]
    out = post("/api/graphql", {"query": query, "variables": variables}, {"Authorization": "Bearer " + token})
    if out.get("errors"): raise RuntimeError(out["errors"])
    return out["data"]

def send_from_bob():
    m = EmailMessage(); m["From"] = "bob@konbi.test"; m["To"] = "alice@konbi.test"; m["Subject"] = SUBJECT
    m.set_content("Here is the plan. Can we meet next week?")
    m.add_attachment(b"the plan", maintype="text", subtype="plain", filename=ATTACHMENT)
    ctx = ssl.create_default_context(); ctx.check_hostname = False; ctx.verify_mode = ssl.CERT_NONE
    with smtplib.SMTP_SSL("stalwart", 465, context=ctx, timeout=30) as s:
        s.login("bob", PW); s.send_message(m)

def open_email(page):
    page.goto(f"https://mail.{D}/en/mail/inbox", wait_until="load"); page.wait_for_timeout(4000)
    # At its left end: the row's hover actions cover the middle of a short subject.
    page.get_by_text(SUBJECT).first.click(position={"x": 8, "y": 8}); page.wait_for_timeout(4000)

def reader_action(page, label):
    """An action of the open message: in its toolbar, or in the toolbar's More menu."""
    open_email(page)
    btn = page.get_by_role("button", name=label)
    if not btn.count():
        page.get_by_role("button", name="More").first.click(); page.wait_for_timeout(800)
        btn = page.get_by_role("menuitem", name=label)
    btn.first.click()

try:
    for folder in (TOP, HOME, f"{HOME}/plans"): dav(folder + "/", "MKCOL")
    dav(f"{HOME}/brief.txt", "PUT", b"brief")
    with sync_playwright() as p:
        page = p.chromium.launch().new_context(viewport={"width": 1400, "height": 900}).new_page()
        page.on("pageerror", lambda e: print("PAGEERROR", str(e)[:300]))
        sign_in(page); page.wait_for_timeout(1500)

        def drive(path):
            page.goto(f"https://mail.{D}/en/apps/drive/files/" + urllib.parse.quote(path), wait_until="load")
            return page_frame(page, "My files", 40)
        def projects(needle, path):
            page.goto(f"https://mail.{D}/en/apps/projects{path}", wait_until="load")
            return page_frame(page, needle, 40)
        def button(f, state): return f.locator(f"[data-testid=folder-project][data-state={state}]")

        # ── Drive: a folder that isn't in a project offers to become one
        f = drive(HOME)
        ok["create offered"] = until(lambda: button(f, "free").count() == 1, 30, page)
        page.screenshot(path="/out/folders-drive-free.png")
        button(f, "free").get_by_role("button", name="Create project").click()
        f = page_frame(page, "New project from a folder", 40)
        ok["form"] = until(lambda: f.locator("[data-testid=from-path]").inner_text() == f"/{HOME}", 30, page)
        ok["name from folder"] = f.locator("[data-testid=new-name]").input_value() == NAME
        ok["says it's only mine"] = f.locator("[data-testid=from-only-you]").count() == 1
        f.locator("[data-testid=new-ref]").fill(REF)
        page.screenshot(path="/out/folders-new.png")
        f.get_by_role("button", name="Create the project").click()
        ok["created"] = until(lambda: f.locator("[data-testid=project-name]").inner_text() == NAME, 40, page)
        slug = page.url.rstrip("/").split("/")[-1]
        files = lambda g: g.locator("[data-testid=section-files]").inner_text()
        ok["its files"] = until(lambda: "brief.txt" in files(f) and f"/{HOME}" in files(f), 30, page)
        page.screenshot(path="/out/folders-project.png")
        f = drive(HOME)
        ok["shows its project"] = until(lambda: button(f, "project").get_by_role("button", name=f"Project: {NAME}").count() == 1, 30, page)
        f = drive(f"{HOME}/plans")
        ok["subfolder in it"] = until(lambda: button(f, "inside").count() == 1, 30, page)
        f = drive(TOP); page.wait_for_timeout(4000)
        ok["nothing on the folder around it"] = f.locator("[data-testid=folder-project]").count() == 0

        # ── move it: the project follows
        ok["moved"] = dav(HOME + "/", "MOVE", Destination=url(MOVED + "/")) in (201, 204)
        f = projects(NAME, f"/p/{slug}")
        ok["project followed"] = until(lambda: f"/{MOVED}" in files(f) and "brief.txt" in files(f), 40, page)
        f.locator("[data-testid=section-files]").get_by_role("button", name="Open the folder").click()
        ok["opens it in Drive"] = until(lambda: "/apps/drive/files/konbi/" in page.url, 20, page)
        f = page_frame(page, "brief.txt", 30)
        ok["still its project"] = bool(f) and until(lambda: button(f, "project").count() == 1, 30, page)
        page.screenshot(path="/out/folders-moved.png")

        # ── an email of the project
        send_from_bob()
        def arrived():
            g = projects(NAME, f"/p/{slug}/emails")
            return until(lambda: g.locator("[data-testid=project-mail]", has_text=REF).count() == 1, 8, page)
        ok["email joined"] = any(arrived() for _ in range(12))

        open_email(page)
        page.get_by_test_id("attachment").last.hover()   # 1.22: a tile's other actions show on hover
        page.get_by_role("button", name="More actions", exact=True).last.click(); page.wait_for_timeout(800)
        page.get_by_text("Save to Drive").first.click()
        f = page_frame(page, "This email is in a project", 30)        # the buttons are the host's
        ok["save: project folder"] = bool(f) and until(lambda: NAME in f.locator("[data-testid=save-projects]").inner_text()
                                                       and f.locator(f'[title="/{MOVED}"]').count() == 1, 30, page)
        page.screenshot(path="/out/folders-save.png")
        page.wait_for_timeout(1500)
        page.get_by_role("button", name="Save here").click()
        ok["attachment in the folder"] = until(lambda: dav(f"{MOVED}/{ATTACHMENT}") == 200, 30, page)

        reader_action(page, "Make a task")
        f = page_frame(page, "Create the task", 30)
        ok["task: says the project"] = until(lambda: NAME in f.locator("[data-testid=draft-from-project]").inner_text(), 30, page)
        ok["task: project's list"] = f.locator("[data-testid=draft-project] option:checked").inner_text() == NAME
        f.locator("[data-testid=draft-title]").fill(TASK); page.wait_for_timeout(500)
        page.screenshot(path="/out/folders-task.png")
        f.get_by_role("button", name="Create the task").click()
        ok["task created"] = until(lambda: f"Task created: {TASK}" in page.locator("body").inner_text(), 20, page)

        reader_action(page, "Add to calendar")
        f = page_frame(page, "Add the event", 30)
        ok["event: says the project"] = until(lambda: NAME in f.locator("[data-testid=event-project]").inner_text(), 30, page)
        f.locator("[data-testid=event-title]").fill(EVENT)
        f.locator("[data-testid=event-date]").fill((dt.date.today() + dt.timedelta(days=4)).isoformat())
        f.locator("[data-testid=event-time]").fill("10:30")
        page.screenshot(path="/out/folders-event.png")
        f.get_by_role("button", name="Add the event").click()
        ok["event created"] = until(lambda: f"Added to your calendar: {EVENT}" in page.locator("body").inner_text(), 20, page)

        f = projects(NAME, f"/p/{slug}")
        ok["task in the project"] = until(lambda: TASK in f.locator("[data-testid=section-tasks]").inner_text(), 30, page)
        ok["event in the project"] = until(lambda: EVENT in f.locator("[data-testid=section-events]").inner_text(), 30, page)
        ok["file in the project"] = until(lambda: ATTACHMENT in files(f), 20, page)
        page.screenshot(path="/out/folders-overview.png", full_page=True)

        # clean up what the browser can
        f.locator("[data-testid=archive]").click(); page.wait_for_timeout(2500)
        page.goto(f"https://mail.{D}/en/calendar", wait_until="load"); page.wait_for_timeout(3000)
        for _ in range(3):
            if page.get_by_text(EVENT).count(): break
            page.get_by_role("button", name=re.compile("Next", re.I)).first.click(); page.wait_for_timeout(1500)
        if page.get_by_text(EVENT).count():
            page.get_by_text(EVENT).first.click(); page.wait_for_timeout(1500)
            for _ in range(2):
                d = page.get_by_role("button", name=re.compile("^Delete", re.I))
                if d.count(): d.last.click(); page.wait_for_timeout(1000)
finally:
    for g in lldap("{ groups { id displayName } }", {})["groups"]:
        if g["displayName"] == NAME: lldap("mutation($g: Int!) { deleteGroup(groupId: $g) { ok } }", {"g": g["id"]})
    for base in (MOVED, HOME):
        for item in (f"/{ATTACHMENT}", "/brief.txt", "/plans/", "/"): dav(base + item, "DELETE")
    dav(TOP + "/", "DELETE")
print(ok); print("project folders e2e ok:", len(ok) == 24 and all(ok.values()))
sys.exit(0 if len(ok) == 24 and all(ok.values()) else 1)
