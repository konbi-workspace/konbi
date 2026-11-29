"""All projects as a grid (bulwark-projects 0.5.0, wiki decision 61): cards side by side,
on their album's cover when it has one, archived ones in a drop-down (0.10.0), one column on a phone; a project's page shows
thumbnails, videos marked (0.6.0, decision 62). Needs the sample photos and the 6-second
video of "Dupont villa".
Usage: E2E_USER=alice python e2e_projects_grid.py"""
import sys
from playwright.sync_api import sync_playwright
sys.path.insert(0, "/tests")
from e2e_plugin import sign_in, D
from e2e_page import page_frame

ok = {}
with sync_playwright() as p:
    page = p.chromium.launch().new_context(viewport={"width": 1400, "height": 900}).new_page()
    errors = []; page.on("pageerror", lambda e: errors.append(str(e)[:300]))
    sign_in(page); page.wait_for_timeout(1500)
    def projects():
        page.goto(f"https://mail.{D}/en/apps/projects", wait_until="load")
        return page_frame(page, "Dupont villa", 40)
    def photo(f, slug):
        card = f.locator(f"[data-testid=project-card][data-slug={slug}]")
        for _ in range(80):
            if card.get_attribute("data-photo") == "1" and card.locator("img").evaluate("i => i.naturalWidth") > 0: return True
            page.wait_for_timeout(250)
        return False
    f = projects()
    cards = f.locator("[data-testid=project-card]")
    ok["cover shown"] = photo(f, "dupont-villa")
    ok["second cover"] = photo(f, "martin-office-fit-out")
    a, b = cards.nth(0).bounding_box(), cards.nth(1).bounding_box()
    ok["side by side"] = abs(a["y"] - b["y"]) < 5 and b["x"] >= a["x"] + a["width"]
    page.screenshot(path="/out/projects-grid.png")
    toggle = f.locator("[data-testid=archived-toggle]")
    old = f.locator("[data-testid=archived-grid] [data-testid=project-card]")
    shown = f.locator("[data-testid=project-grid] [data-testid=project-card]")
    ok["archived ones hidden at first"] = toggle.get_attribute("aria-expanded") == "false" and old.count() == 0 and cards.count() == shown.count()
    toggle.click(); page.wait_for_timeout(1500)
    ok["and shown on demand"] = old.count() > 0 and f"({old.count()})" in toggle.inner_text() and cards.count() == shown.count() + old.count()
    ok["plain card without photo"] = f.locator("[data-testid=project-card][data-photo='0']").count() > 0
    toggle.scroll_into_view_if_needed(); page.wait_for_timeout(500)
    page.screenshot(path="/out/projects-grid-archived.png")
    toggle.click(); page.wait_for_timeout(300)
    ok["and hidden again"] = old.count() == 0
    f.locator("[data-testid=project-card][data-slug=dupont-villa]").click()
    g = page_frame(page, "Dupont villa", 30)
    page.wait_for_timeout(2000)
    ok["card opens the project"] = "/projects/p/dupont-villa" in page.url
    g = page_frame(page, "Dupont villa", 30)
    tiles = g.locator("[data-testid=project-photo]")
    def drawn():
        for _ in range(100):
            if tiles.count() >= 5 and g.locator("[data-testid=project-photo] img").count() == tiles.count() \
               and all(g.locator("[data-testid=project-photo] img").evaluate_all("l => l.map(i => i.naturalWidth > 0)")): return True
            page.wait_for_timeout(250)
        return False
    ok["thumbnails"] = drawn()
    ok["video marked"] = g.locator("[data-testid=project-photo][data-video='1'] [data-testid=video-mark]").inner_text().replace(" ", "") .endswith("0:06")
    g.locator("[data-testid=section-photos]").scroll_into_view_if_needed(); page.wait_for_timeout(800)
    page.screenshot(path="/out/projects-photos.png")
    tiles.first.click(); page.wait_for_timeout(2500)
    ok["thumbnail opens the album"] = "/apps/photos/albums/" in page.url
    page.set_viewport_size({"width": 390, "height": 800})
    f = projects(); photo(f, "dupont-villa")
    a, b = f.locator("[data-testid=project-card]").nth(0).bounding_box(), f.locator("[data-testid=project-card]").nth(1).bounding_box()
    ok["one column on a phone"] = abs(a["x"] - b["x"]) < 5 and b["y"] >= a["y"] + a["height"] and a["width"] <= 390
    page.screenshot(path="/out/projects-grid-phone.png")
    ok["no page errors"] = not errors
    if errors: print(errors[:3])
print(ok); print("projects grid ok:", len(ok) == 13 and all(ok.values()))
sys.exit(0 if len(ok) == 13 and all(ok.values()) else 1)
