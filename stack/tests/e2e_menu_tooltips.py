"""An app's tooltip in the menu bar is its title alone, also in French, where "Tâches" and
"Projets" are not the plugins' own names (konbi20).
Usage: E2E_USER=alice python e2e_menu_tooltips.py"""
import sys
from playwright.sync_api import sync_playwright
sys.path.insert(0, "/tests")
from e2e_plugin import sign_in, D

ok = {}
with sync_playwright() as p:
    page = p.chromium.launch().new_context(viewport={"width": 1440, "height": 900}).new_page()
    sign_in(page); page.wait_for_timeout(1500)
    for locale, expected in (("fr", ("Tâches", "Projets")), ("en", ("Tasks", "Projects"))):
        page.goto(f"https://mail.{D}/{locale}/apps/projects/projects", wait_until="load")
        page.locator("[data-plugin-page-link='projects/projects']").first.wait_for(timeout=30000)
        page.locator("[data-plugin-page-link='tasks/tasks']").first.wait_for(timeout=30000)
        page.wait_for_timeout(2000)
        titles = page.locator("[data-plugin-page-link]").evaluate_all("l => l.map(a => a.getAttribute('title'))")
        print(locale, titles)
        ok[f"{locale}: translated titles"] = all(t in titles for t in expected)
        ok[f"{locale}: no name in brackets"] = bool(titles) and not any("(" in (t or "") for t in titles)
        page.screenshot(path=f"/out/menu-{locale}.png")
for name, passed in ok.items(): print("PASS" if passed else "FAIL", name)
good = len(ok) == 4 and all(ok.values())
print("menu tooltips ok:", good)
sys.exit(0 if good else 1)
