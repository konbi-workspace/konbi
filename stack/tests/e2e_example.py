"""The example project (example-project/, made beforehand with run.sh add) seen in a browser
as alice: its page and tabs, the Drive folder, the Photos album, the tasks and one opened
back to its email, the calendar, the mail list and its room in Chat. Screenshots go to /out.
Changes nothing but what reading changes (unread marks).
  docker run --rm --network konbi_default -e BASE_DOMAIN -e TEST_USER_PASSWORD -v "$PWD/tests:/tests:ro" -v <dir>:/out \\
    mcr.microsoft.com/playwright/python:v1.55.0-noble sh -c "pip -q install playwright==1.55.0; python /tests/e2e_example.py\""""
import re, sys
from playwright.sync_api import sync_playwright
sys.path.insert(0, "/tests")
import e2e_plugin
from e2e_plugin import sign_in, D
from e2e_page import page_frame

NAME, SLUG = "Lambert house renovation", "lambert-house-renovation"
ok = {}

with sync_playwright() as p:
    b = p.chromium.launch()
    page = b.new_context(viewport={"width": 1440, "height": 1000}).new_page()
    sign_in(page); page.wait_for_timeout(2000)

    def open_(path, needle, name, settle=3500):
        page.goto(f"https://mail.{D}/en/{path}", wait_until="load")
        f = page_frame(page, needle, 40)
        page.wait_for_timeout(settle); page.screenshot(path=f"/out/{name}.png")
        ok[name] = bool(f)
        return f

    def has(f, *texts):
        if not f: return False
        body = f.inner_text("body")
        missing = [t for t in texts if t not in body]
        if missing: print("missing:", missing)
        return not missing

    f = open_(f"apps/projects/p/{SLUG}", NAME, "project-overview", 9000)
    ok["overview lists files, tasks, mail and team"] = has(f, "Joinery quote.pdf", "Approve the beam calculation", "Beam delivery", "Bob Test")
    if f:       # each document with its type's icon, as in Drive (bulwark-projects 0.11.1)
        rows = f.get_by_test_id("project-file")
        looks = {rows.nth(i).inner_text().split("\n")[0].rsplit(".", 1)[-1]: rows.nth(i).locator("svg").first.get_attribute("class") for i in range(rows.count())}
        colours = {ext: next((c for c in (k or "").split() if c.startswith("text-")), None) for ext, k in looks.items()}
        print("document icons:", colours)
        ok["documents have their type's icon"] = {"pdf", "jpg", "csv"} <= set(colours) and len({colours[x] for x in ("pdf", "jpg", "csv")}) == 3
    # The summary's links (bulwark-projects 0.11.0). The last needs the local AI running.
    for name, testid, address, wait in (("task", "summary-link-task", "/apps/tasks/task/", 20), ("event", "summary-link-event", "/calendar/agenda", 20),
                                        ("document", "summary-link-file", "/apps/drive/files/~view", 20), ("email", "summary-link-mail", "/mail/", 300)):
        page.goto(f"https://mail.{D}/en/apps/projects/p/{SLUG}", wait_until="load")
        g = page_frame(page, NAME, 40)
        link = g.get_by_test_id(testid).first
        link.wait_for(timeout=wait * 1000)
        if name == "email":
            link.hover(); page.wait_for_timeout(500); page.screenshot(path="/out/project-summary.png")
        link.click(); page.wait_for_timeout(5000); page.screenshot(path=f"/out/link-{name}.png")
        ok[f"the summary's {name} link opens it"] = address in page.url
        if address not in page.url: print("went to", page.url)
    f = open_(f"apps/projects/p/{SLUG}", NAME, "project-overview", 6000)
    if f:
        section = f.get_by_test_id("section-chat")
        section.get_by_test_id("project-message").first.wait_for(timeout=20000)
        section.scroll_into_view_if_needed(); page.wait_for_timeout(1500); page.screenshot(path="/out/project-chat.png")
        # Five messages start something; the other four are replies, counted on theirs.
        ok["the project's chat messages"] = section.get_by_test_id("project-message").count() == 5 and has(f, "I'll bring the damp meter.", "1 reply", "3 replies", "Beam calculation.pdf")
        section.get_by_test_id("project-message").filter(has_text="beam calculation").click(); page.wait_for_timeout(7000)
        page.screenshot(path="/out/project-chat-opened.png")
        thread = page_frame(page, "do it tomorrow morning", 20)
        ok["a message opens in Chat, with its thread"] = "/apps/chat/r/" in page.url and bool(thread)
    f = open_(f"apps/projects/p/{SLUG}/emails", "Structural survey", "project-emails")
    ok["emails"] = has(f, "Joinery quote", "Asbestos survey", "Beam delivery", "added automatically")
    f = open_(f"apps/projects/p/{SLUG}/events", "Site meeting", "project-events")
    ok["events"] = has(f, "Site meeting: kitchen and cellar", "Sketch review with the client")
    f = open_(f"apps/projects/p/{SLUG}/people", "Claire Lambert", "project-people")
    ok["people"] = has(f, "Marc Petit", "Nadia Rossi", "Planning office")
    open_("apps/drive/files/Lambert%20house%20renovation", "01 Brief", "drive-folder")
    f = open_("apps/drive/files/Lambert%20house%20renovation/03%20Design", "Kitchen concept.jpg", "drive-design", 6000)
    open_("apps/photos", "Albums", "photos", 6000)
    f = open_("apps/tasks", NAME, "tasks-home")
    if f:
        f.get_by_text(NAME, exact=True).first.click(); page.wait_for_timeout(4000); page.screenshot(path="/out/tasks-project.png")
        ok["tasks listed"] = has(f, "Approve the beam calculation", "Add the larder cupboard")
        f.get_by_text("Approve the beam calculation").first.click(); page.wait_for_timeout(2500); page.screenshot(path="/out/tasks-task.png")
        button = f.get_by_test_id("open-email")
        ok["a task leads back to its email"] = button.count() == 1
        if button.count():
            button.click(); page.wait_for_timeout(5000); page.screenshot(path="/out/tasks-email.png")
            ok["the email opens"] = "/mail/" in page.url and page.get_by_text("With the floor opened up").count() > 0
    page.goto(f"https://mail.{D}/en/calendar", wait_until="load"); page.wait_for_timeout(7000); page.screenshot(path="/out/calendar.png")
    ok["calendar"] = page.get_by_text(re.compile("Site meeting|Beam delivery|quote expires|Planning: last day")).count() > 0
    page.goto(f"https://mail.{D}/en/mail/inbox", wait_until="load"); page.wait_for_timeout(6000); page.screenshot(path="/out/mail-inbox.png")
    ok["mail"] = page.get_by_text("Can we meet on site").count() > 0
    errors = []
    page.on("pageerror", lambda e: errors.append(str(e)[:200]))
    page.on("console", lambda m: m.type == "error" and errors.append(m.text[:200]))
    f = open_("apps/chat", "Projects", "chat-home", 5000)
    if not f: print("frames:", [x.url[-60:] for x in page.frames], "errors:", errors[-8:])
    if f:
        f.locator("nav button[type=button]", has_text=NAME[:20]).first.click(); page.wait_for_timeout(5000); page.screenshot(path="/out/chat-room.png")
        ok["the project's room"] = has(f, "cellar is wetter", "Claire picked oak fronts")
    b.close()

for name, good in ok.items(): print("PASS" if good else "FAIL", name)
print("ok:", all(ok.values()))
print("screenshots: /out")
