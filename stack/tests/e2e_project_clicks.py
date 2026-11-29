"""A project stays on screen after it is clicked, from the cards of All projects and from the
menu, and when going from one project to another. Needs the example project.
Usage: E2E_USER=alice python e2e_project_clicks.py"""
import sys
from playwright.sync_api import sync_playwright
sys.path.insert(0, "/tests")
from e2e_plugin import sign_in, D

NAMES = ("Lambert house renovation", "Dupont villa", "Martin office fit-out", "MERCIER")
ok = {}
with sync_playwright() as p:
    page = p.chromium.launch().new_context(viewport={"width": 1440, "height": 900}).new_page()
    errors = []
    page.on("pageerror", lambda e: errors.append(str(e)[:400]))
    page.on("console", lambda m: m.type in ("error", "warning") and print("console", m.type, m.text[:500]))
    sign_in(page); page.wait_for_timeout(1500)
    page.locator("[data-plugin-page-link='projects/projects']").first.click()
    def frames():
        found = []
        for fr in page.frames[1:]:
            try:
                if fr.locator("[data-testid=nav-all]").count(): found.append(fr)
            except Exception: pass
        return found
    def frame(t=30):
        for _ in range(t * 2):
            shown = frames()
            if shown: return shown[0]
            page.wait_for_timeout(500)
    def shown(name):
        f = frame(5)
        try: return bool(f) and f.locator("[data-testid=view-title]", has_text=name).count() >= 1 or bool(f) and name in f.locator("body").inner_text()[:600] and f.locator("[data-testid=section-files]").count() == 1
        except Exception: return False
    def stays(label, name):
        page.wait_for_timeout(2500)
        for second in (3, 10, 20, 35):
            page.wait_for_timeout((second - (0 if second == 3 else previous[0])) * 1000); previous[0] = second
            f = frame(1)
            alive = bool(f) and f.locator("[data-testid=section-files]").count() == 1
            if not alive:
                print(label, "gone after", second, "s; url", page.url.split("/apps/")[-1], "frames", len(page.frames))
                page.screenshot(path=f"/out/gone-{label.replace(' ', '-')}.png"); ok[label] = False; return False
        ok[label] = True; page.screenshot(path=f"/out/{label.replace(' ', '-')}.png"); return True
    previous = [0]
    frame().get_by_text(NAMES[0]).last.wait_for(timeout=20000)
    for n, name in enumerate(NAMES):                      # from the menu, one project after another
        f = frame()
        if not f: break
        f.locator("[data-testid=nav-project]").filter(has_text=name).click(); previous[0] = 0
        stays(f"menu {name}", name)
    f = frame()
    if f:
        f.locator("[data-testid=nav-all]").click(); page.wait_for_timeout(2500)
        frame().locator("[data-testid=project-grid] >> text=" + NAMES[0]).first.click(); previous[0] = 0
        stays("card " + NAMES[0], NAMES[0])
    print("errors:", errors[:5])
    ok["no page errors"] = not errors
for name, passed in ok.items(): print("PASS" if passed else "FAIL", name)
good = len(ok) == len(NAMES) + 2 and all(ok.values())
print("project clicks ok:", good)
sys.exit(0 if good else 1)
