"""Projects P1 and P2 (bulwark-projects SPEC, wiki decision 54): alice creates a project with
bob; the overview shows its sections; "Open the folder" opens Drive on the project folder; an
email added with "Add to project" shows in the project; she renames it (the tag stays), adds a
contact, finds an event and an email by the project's name and adds them; takes the event out
and puts a contact in with the "Projects" switches in Calendar and Contacts; bob sees the
project. Cleans up (deletes the event and the contact, archives the project).
Usage: python e2e_projects.py"""
import base64, datetime as dt, json, re, smtplib, ssl, sys, time, urllib.request
from email.message import EmailMessage
from playwright.sync_api import sync_playwright
sys.path.insert(0, "/tests")
import e2e_plugin
from e2e_plugin import sign_in, D
from e2e_page import page_frame

ok = {}
NAME = f"E2E project {int(time.time())}"
RENAMED = f"{NAME} (été)"
EVENT = f"Site visit {RENAMED}"            # found by the project's current name

def send_mail(subject):
    m = EmailMessage(); m["From"] = m["To"] = "alice@konbi.test"; m["Subject"] = subject; m.set_content("About the project.")
    ctx = ssl.create_default_context(); ctx.check_hostname = False; ctx.verify_mode = ssl.CERT_NONE
    with smtplib.SMTP_SSL("stalwart", 465, context=ctx, timeout=30) as s:
        s.login("alice", e2e_plugin.PW); s.send_message(m)

def jmap(calls, kind="calendars"):
    """alice's calendar or contacts over JMAP, to prepare and check items."""
    auth = {"Authorization": "Basic " + base64.b64encode(f"alice:{e2e_plugin.PW}".encode()).decode(), "Content-Type": "application/json"}
    def send(url, body=None):
        return json.load(urllib.request.urlopen(urllib.request.Request(url, data=body and json.dumps(body).encode(), headers=auth), timeout=30))
    session = send(f"https://stalwart.{D}/jmap/session")
    account = session["primaryAccounts"][f"urn:ietf:params:jmap:{kind}"]
    body = {"using": ["urn:ietf:params:jmap:core", f"urn:ietf:params:jmap:{kind}"],
            "methodCalls": [[name, {"accountId": account, **args}, str(n)] for n, (name, args) in enumerate(calls)]}
    return [r[1] for r in send(f"https://stalwart.{D}/jmap/", body)["methodResponses"]]

def until(fn, t=30, page=None):
    for _ in range(t * 4):
        try:
            if fn(): return True
        except Exception: pass
        page.wait_for_timeout(250)
    return False

def projects(page):
    page.goto(f"https://mail.{D}/en/apps/projects/projects", wait_until="load")
    return page_frame(page, "My projects", 40)

with sync_playwright() as p:
    b = p.chromium.launch()
    e2e_plugin.USER = "alice"
    page = b.new_context(viewport={"width": 1400, "height": 900}).new_page()
    sign_in(page); page.wait_for_timeout(1500)
    f = projects(page)
    ok["page"] = bool(f)
    f.get_by_role("button", name="New project").first.click()
    f.locator("[data-testid=new-name]").fill(NAME); f.locator("[data-testid=new-ref]").fill("2026-099")
    f.locator("[data-testid=person-search]").fill("bob")
    ok["bob found"] = until(lambda: f.locator("[data-testid=person-choice]").count() > 0, 15, page)
    f.locator("[data-testid=person-choice]").first.click()
    ok["bob chosen"] = until(lambda: f.locator("[data-testid=chosen-person]").count() == 1, 5, page)
    page.screenshot(path="/out/projects-new.png")
    f.get_by_role("button", name="Create the project").click()
    ok["created"] = until(lambda: f.locator("[data-testid=project-name]").inner_text() == NAME, 40, page)
    ok["sections"] = all(f.locator(f"[data-testid=section-{s}]").count() == 1 for s in ("files", "tasks", "mail", "events", "photos", "team"))
    ok["team"] = until(lambda: f.locator("[data-testid=member]").count() == 2, 10, page)
    page.screenshot(path="/out/projects-page.png")
    slug = page.url.rstrip("/").split("/")[-1]
    # Drive opens on the project folder (it appears within a minute).
    f.get_by_role("button", name="Open the folder").click()
    ok["drive opened"] = until(lambda: "/apps/drive/" in page.url and NAME.replace(" ", "%20") in page.url, 20, page)
    # An email into the project.
    page.goto(f"https://mail.{D}/en/mail/inbox", wait_until="load"); page.wait_for_timeout(4000)
    page.locator("[data-testid=email-list-item], [role=option], [data-email-id]").first.click(); page.wait_for_timeout(1500)
    btn = page.get_by_role("button", name="Add to project")
    if not btn.count():
        page.get_by_role("button", name="More").first.click(); btn = page.get_by_role("menuitem", name="Add to project")
    ok["action"] = btn.count() > 0
    btn.first.click()
    g = page_frame(page, NAME, 30)
    ok["picker"] = bool(g)
    g.locator("[data-testid=pick-project]", has_text=NAME).get_by_role("checkbox").click()
    ok["tagged"] = until(lambda: f"Added to {NAME}" in page.locator("body").inner_text(), 15, page)   # the dialog closes
    page.goto(f"https://mail.{D}/en/apps/projects/projects/p/{slug}", wait_until="load")
    f = page_frame(page, NAME, 40)
    ok["email in project"] = until(lambda: f.locator("[data-testid=project-mail]").count() >= 1, 30, page)
    page.screenshot(path="/out/projects-page-mail.png")
    # bob
    e2e_plugin.USER = "bob"
    page2 = b.new_context(viewport={"width": 1400, "height": 900}).new_page()
    sign_in(page2); page2.wait_for_timeout(1500)
    g2 = projects(page2)
    ok["bob sees it"] = until(lambda: g2.locator("[data-testid=project-card]", has_text=NAME).count() == 1, 20, page2)
    # P2: rename (slug and tag stay)
    f.locator("[data-testid=rename]").click(); f.locator("[data-testid=edit-name]").fill(RENAMED)
    f.locator("[data-testid=settings] button[type=submit]").click()
    ok["renamed"] = until(lambda: f.locator("[data-testid=project-name]").inner_text() == RENAMED, 40, page)
    ok["slug kept"] = page.url.rstrip("/").split("/")[-1] == slug
    ok["email still there"] = until(lambda: f.locator("[data-testid=project-mail]").count() >= 1, 30, page)
    # a contact
    f.get_by_role("tab", name=re.compile("^People")).click()
    ok["team tab"] = until(lambda: f.locator("[data-testid=member]").count() == 2, 15, page)
    f.locator("[data-testid=contact-name]").fill("Ana Client"); f.locator("[data-testid=contact-email]").fill("ana@client.test")
    f.locator("[data-testid=contact-role]").fill("Client"); f.get_by_role("button", name="Add contact").click()
    ok["contact added"] = until(lambda: f.locator("[data-testid=contact]", has_text="ana@client.test").count() == 1, 20, page)
    page.screenshot(path="/out/projects-people.png")
    # an event named after the project: found, added, upcoming
    cal = jmap([("Calendar/get", {})])[0]["list"][0]["id"]
    when = (dt.date.today() + dt.timedelta(days=5)).isoformat() + "T10:00:00"
    made = jmap([("CalendarEvent/set", {"create": {"e": {"@type": "Event", "calendarIds": {cal: True}, "title": EVENT, "start": when, "duration": "PT1H", "timeZone": "Europe/Paris"}}})])[0]
    event = made["created"]["e"]["id"]
    try:
        page.goto(f"https://mail.{D}/en/apps/projects/projects/p/{slug}/events", wait_until="load")
        f = page_frame(page, "Find events", 40)   # headings are shown in capitals
        f.locator("[data-testid=find-events]").click()
        found = f.locator("[data-testid=found] [data-testid=project-event]", has_text=EVENT)
        ok["event found"] = until(lambda: found.count() == 1, 30, page)
        f.locator("[data-testid=add-found]").click()
        ok["event added"] = until(lambda: found.count() == 0 and f.locator("[data-testid=project-event]", has_text=EVENT).count() == 1, 30, page)
        got = jmap([("CalendarEvent/get", {"ids": [event]})])[0]["list"][0]
        ok["event tagged on server"] = f"$label:p-{slug}" in (got.get("keywords") or {})
        page.screenshot(path="/out/projects-events.png")
        # an email named after the project: found and added
        send_mail(f"Quote for {RENAMED}"); page.wait_for_timeout(5000)
        f.get_by_role("tab", name=re.compile("^Emails")).click()
        hit = f.locator("[data-testid=found] [data-testid=project-mail]", has_text=f"Quote for {RENAMED}")
        def look():
            if hit.count(): return True
            f.locator("[data-testid=find-mail]").click(); page.wait_for_timeout(3000); return hit.count() > 0
        ok["email found"] = until(look, 20, page)
        f.locator("[data-testid=add-found]").click()
        ok["found email added"] = until(lambda: hit.count() == 0 and f.locator("[data-testid=project-mail]", has_text="Quote for").count() == 1, 30, page)
        page.screenshot(path="/out/projects-find-mail.png")
        # the "Projects" switches in an event's details
        page.goto(f"https://mail.{D}/en/calendar", wait_until="load"); page.wait_for_timeout(4000)
        shown = page.get_by_text(EVENT)                       # month view; next month if needed
        if not shown.count(): page.get_by_role("button", name="Next", exact=True).first.click(); page.wait_for_timeout(2500)
        shown.first.click()
        g = page_frame(page, RENAMED, 30)
        row = g.locator("[data-testid=pick-project]", has_text=RENAMED)
        ok["event switch on"] = until(lambda: row.get_attribute("data-on") == "1", 20, page)
        page.screenshot(path="/out/projects-event-detail.png")
        row.get_by_role("checkbox").click()
        ok["event taken out"] = until(lambda: f"$label:p-{slug}" not in (jmap([("CalendarEvent/get", {"ids": [event]})])[0]["list"][0].get("keywords") or {}), 20, page)
        # the "Projects" switches on a contact
        person = f"Zed Supplier {int(time.time())}"
        book = jmap([("AddressBook/get", {})], "contacts")[0]["list"][0]["id"]
        card = jmap([("ContactCard/set", {"create": {"c": {"@type": "Card", "version": "1.0", "addressBookIds": {book: True},
            "name": {"full": person}, "emails": {"e": {"address": "zed@supplier.test"}}}}})], "contacts")[0]["created"]["c"]["id"]
        try:
            page.goto(f"https://mail.{D}/en/contacts", wait_until="load"); page.wait_for_timeout(4000)
            page.get_by_text(person).first.click()
            g = page_frame(page, "Add to project", 30)
            g.locator("[data-testid=choose-projects]").click()
            row = g.locator("[data-testid=pick-project]", has_text=RENAMED)
            row.get_by_role("checkbox").click()
            ok["contact switched on"] = until(lambda: row.get_attribute("data-on") == "1", 20, page)
            page.screenshot(path="/out/projects-contact.png")
            page.goto(f"https://mail.{D}/en/apps/projects/projects/p/{slug}/people", wait_until="load")
            f = page_frame(page, RENAMED, 40)
            ok["contact on project"] = until(lambda: f.locator("[data-testid=contact]", has_text="zed@supplier.test").count() == 1, 20, page)
        finally:
            jmap([("ContactCard/set", {"destroy": [card]})], "contacts")
    finally:
        jmap([("CalendarEvent/set", {"destroy": [event]})])
    page.goto(f"https://mail.{D}/en/apps/projects/projects/p/{slug}", wait_until="load")
    f = page_frame(page, RENAMED, 40)
    # clean up: archive
    f.locator("[data-testid=archive]").click()
    ok["archived"] = until(lambda: "Bring back the project" in f.locator("body").inner_text(), 20, page)
    print(ok); print("projects ok:", all(ok.values()))
    sys.exit(0 if all(ok.values()) else 1)
