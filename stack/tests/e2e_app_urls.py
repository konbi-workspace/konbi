"""Addresses of the apps (konbi-bulwark konbi14, wiki decision 63): a plugin page named after
its plugin is at /apps/<plugin>, from the app bar and from inside the app; the old long
addresses open the same place and become short; Drive keeps /apps/drive/files.
Needs the "Order bay window" task in "Dupont villa" and photos in its album.
Usage: E2E_USER=alice python e2e_app_urls.py"""
import re, sys
from playwright.sync_api import sync_playwright
sys.path.insert(0, "/tests")
from e2e_plugin import sign_in, D
from e2e_page import page_frame

ok = {}
with sync_playwright() as p:
    page = p.chromium.launch().new_context(viewport={"width": 1400, "height": 900}).new_page()
    errors = []; page.on("pageerror", lambda e: errors.append(str(e)[:300]))
    sign_in(page); page.wait_for_timeout(4000)
    def path(): return re.sub(r"^https://[^/]+(/(en|fr|de))?", "", page.url).split("?")[0]
    def at(want, t=30):
        for _ in range(t * 4):
            if path() == want: return True
            page.wait_for_timeout(250)
        print("at", path(), "wanted", want); return False
    def rail(app): page.locator(f'a[href$="/apps/{app}"]').first.click()
    for app, needle in (("projects", "Dupont villa"), ("tasks", "My tasks"), ("photos", "Albums")):
        rail(app)
        ok[f"{app} from the app bar"] = at(f"/apps/{app}") and bool(page_frame(page, needle, 40))
    rail("drive/files"); ok["drive keeps its page"] = at("/apps/drive/files")
    def go(to, needle):
        page.goto(f"https://mail.{D}/en{to}", wait_until="load"); return page_frame(page, needle, 40)
    ok["old address becomes short"] = bool(go("/apps/projects/projects", "Dupont villa")) and at("/apps/projects")
    f = go("/apps/projects/projects/p/dupont-villa", "Dupont villa")
    ok["old project address"] = bool(f) and at("/apps/projects/p/dupont-villa")
    f.locator("[data-testid=section-photos]").get_by_role("button", name="Open the album").click()
    for _ in range(60):
        if path().startswith("/apps/photos/albums/"): break
        page.wait_for_timeout(250)
    ok["into Photos"] = bool(re.fullmatch(r"/apps/photos/albums/[0-9a-f-]{36}", path()))
    f = go("/apps/projects", "Dupont villa")
    f.locator("[data-testid=project-card][data-slug=dupont-villa]").click()
    ok["inside the app"] = at("/apps/projects/p/dupont-villa")
    f = go("/apps/projects/p/dupont-villa", "Order bay window")
    f.locator("[data-testid=project-task]", has_text="Order bay window").get_by_text("Order bay window").click(); page.wait_for_timeout(2500)
    ok["a task"] = bool(re.fullmatch(r"/apps/tasks/task/\d+", path()))
    task = path().rsplit("/", 1)[-1]
    f = go(f"/apps/tasks/tasks/tasks/{task}", "Order bay window")
    page.wait_for_timeout(2000)
    ok["old task link"] = bool(f) and "Order bay window" in f.locator("body").inner_text() and path().endswith(f"/{task}")
    ok["no page errors"] = not errors
    if errors: print(errors[:3])
print(ok); print("app urls ok:", len(ok) == 11 and all(ok.values()))
sys.exit(0 if len(ok) == 11 and all(ok.values()) else 1)
