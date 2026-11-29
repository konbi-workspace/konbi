"""The menu bar (wiki decision 98): Projects is the last app, and a tooltip names an app
once. Collapsed bar and phone tab bar.
Usage: E2E_USER=alice python e2e_menu_bar.py"""
import sys
from playwright.sync_api import sync_playwright
sys.path.insert(0, "/tests")
from e2e_plugin import sign_in, D

ok = {}
with sync_playwright() as p:
    page = p.chromium.launch().new_context(viewport={"width": 1400, "height": 900}).new_page()
    errors = []; page.on("pageerror", lambda e: errors.append(str(e)[:300]))
    sign_in(page); page.wait_for_timeout(2000)
    links = page.locator("[data-plugin-page-link]")
    def look():
        page.goto(f"https://mail.{D}/en/mail/inbox", wait_until="load")
        for _ in range(80):
            if links.count() >= 5: break
            page.wait_for_timeout(250)
        page.wait_for_timeout(3000)
        return [links.nth(i).get_attribute("data-plugin-page-link").split("/")[0] for i in range(links.count())]
    order = look(); titles = [links.nth(i).get_attribute("title") for i in range(links.count())]
    print("order:", order, "titles:", titles)
    ok["projects is last"] = order[-1] == "projects" and len(order) == len(set(order)) >= 5
    ok["the others keep their order"] = order[:-1] == ["tasks", "drive", "photos", "chat"]
    ok["each tooltip names its app once"] = titles == ["Tasks", "Drive", "Photos", "Chat", "Projects"]
    links.last.hover(); page.wait_for_timeout(500); page.screenshot(path="/out/menu.png")
    links.last.click(); page.wait_for_timeout(2500)
    ok["and opens Projects"] = "/apps/projects" in page.url
    page.set_viewport_size({"width": 390, "height": 800})
    ok["last on a phone too"] = look()[-1] == "projects"
    page.screenshot(path="/out/menu-phone.png")
    ok["no page errors"] = not errors
    if errors: print(errors[:3])
for name, passed in ok.items(): print("PASS" if passed else "FAIL", name)
print("menu bar ok:", all(ok.values()))
sys.exit(0 if all(ok.values()) else 1)
