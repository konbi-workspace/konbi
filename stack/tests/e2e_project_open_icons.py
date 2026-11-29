"""Every box of a project's overview leads to all of what it shows by the same icon
(bulwark-projects 0.12.1). Needs the example project (example-project/).
Usage: E2E_USER=alice python e2e_project_open_icons.py"""
import sys
from playwright.sync_api import sync_playwright
sys.path.insert(0, "/tests")
from e2e_plugin import sign_in, D
from e2e_page import page_frame

NAME, SLUG = "Lambert house renovation", "lambert-house-renovation"
BOXES = ("files", "tasks", "mail", "events", "team", "chat", "photos")

ok = {}
with sync_playwright() as p:
    page = p.chromium.launch().new_context(viewport={"width": 1440, "height": 1400}).new_page()
    errors = []; page.on("pageerror", lambda e: errors.append(str(e)[:300]))
    sign_in(page); page.wait_for_timeout(1500)
    page.goto(f"https://mail.{D}/en/apps/projects/p/{SLUG}", wait_until="load")
    f = page_frame(page, NAME, 40)
    icon = lambda box: f.locator(f"[data-testid=section-{box}] [data-testid=open-all]")
    f.locator("[data-testid=section-chat] [data-testid=open-all]").wait_for(timeout=30000)
    page.wait_for_timeout(2500)
    ok["one in every box"] = all(icon(b).count() == 1 for b in BOXES)
    if not ok["one in every box"]: print({b: icon(b).count() for b in BOXES})
    drawn = [icon(b).locator("svg").inner_html() for b in BOXES if icon(b).count()]
    ok["the same icon"] = len(drawn) == len(BOXES) and len(set(drawn)) == 1
    ok["no text beside it"] = all(icon(b).inner_text().strip() == "" for b in BOXES)
    names = [icon(b).get_by_role("button").get_attribute("title") for b in BOXES]
    print(names)
    ok["each says where it goes"] = all(names)
    heads = {b: round(f.locator(f"[data-testid=section-{b}] h2").first.evaluate("h => h.parentElement.getBoundingClientRect().height")) for b in BOXES}
    heads["summary"] = round(f.locator("[data-testid=section-summary] h2").first.evaluate("h => h.parentElement.getBoundingClientRect().height"))
    print(heads)
    ok["heads as high as before"] = max(heads[b] for b in BOXES) <= 46
    page.screenshot(path="/out/open-icons.png", full_page=True)
    icon("mail").get_by_role("button").click(); page.wait_for_timeout(2500)
    ok["emails: the project's emails"] = page.url.rstrip("/").endswith(f"/p/{SLUG}/emails")
    page.goto(f"https://mail.{D}/en/apps/projects/p/{SLUG}", wait_until="load")
    f = page_frame(page, NAME, 40); icon("files").get_by_role("button").click(timeout=30000); page.wait_for_timeout(3000)
    ok["documents: the folder in Drive"] = "/apps/drive/files/" in page.url
    ok["no page errors"] = not errors
    if errors: print(errors[:3])
for name, passed in ok.items(): print("PASS" if passed else "FAIL", name)
good = len(ok) == 8 and all(ok.values())
print("project open icons ok:", good)
sys.exit(0 if good else 1)
