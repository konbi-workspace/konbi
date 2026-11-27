"""Projects P1 (bulwark-projects SPEC, wiki decision 54): alice creates a project with bob;
the project page shows its sections; "Open the folder" opens Drive on the project folder;
an email added to the project with "Add to project" shows in the project's Emails; bob
sees the project. Cleans up by archiving it.
Usage: python e2e_projects.py"""
import re, sys, time
from playwright.sync_api import sync_playwright
sys.path.insert(0, "/tests")
import e2e_plugin
from e2e_plugin import sign_in, D
from e2e_page import page_frame

ok = {}
NAME = f"E2E project {int(time.time())}"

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
    ok["sections"] = all(f.locator(f"[data-testid=section-{s}]").count() == 1 for s in ("files", "tasks", "mail", "photos", "team"))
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
    g.locator("[data-testid=pick-project]", has_text=NAME).click()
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
    # clean up: archive
    f.locator("[data-testid=archive]").click()
    ok["archived"] = until(lambda: "Bring back the project" in f.locator("body").inner_text(), 20, page)
    print(ok); print("projects ok:", all(ok.values()))
    sys.exit(0 if all(ok.values()) else 1)
