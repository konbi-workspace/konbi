"""The News app (README, "News"): the NEWS side of the rail, the first news, the sources, a tag.
Run inside the playwright image (see scripts/test.sh); screenshots in /out."""
import os, sys; sys.path.insert(0, os.path.dirname(__file__))
from playwright.sync_api import sync_playwright
from e2e_plugin import sign_in, D


def frame_with(page, test, tries=600):
    """The plugin's frame once `test(frame)` holds."""
    for _ in range(tries):
        for f in page.frames:
            try:
                if "frame=slot" in f.url and test(f): return f
            except Exception: pass
        page.wait_for_timeout(500)
    return None


ok = {}
with sync_playwright() as p:
    page = p.chromium.launch().new_context(viewport={"width": 1366, "height": 900}, locale="fr-FR").new_page()
    sign_in(page)
    page.wait_for_selector("[data-workspace-menu]", timeout=60000)
    page.locator("[data-workspace-menu]").first.click()
    page.wait_for_timeout(500)
    page.screenshot(path="/out/news-1-sides.png")
    ok["NEWS is among the sides"] = page.get_by_test_id("workspace-news").count() > 0
    page.get_by_test_id("workspace-news").first.click()
    page.wait_for_url("**/apps/news", timeout=30000)
    f = frame_with(page, lambda f: f.locator("[data-testid=story]").count() > 5)
    ok["the first news arrive"] = f is not None
    page.wait_for_timeout(45000)
    page.screenshot(path="/out/news-2-news.png")
    if f:
        ok["pictures are shown"] = f.locator("img").count() > 0
        f.get_by_test_id("story").nth(0).locator("button").first.click()
        ok["an article opens beside the list"] = frame_with(page, lambda f: len(f.get_by_test_id("article").inner_text(timeout=500)) > 300, 120) is not None
        page.wait_for_timeout(8000)
        page.screenshot(path="/out/news-5-article.png")
        f.get_by_test_id("nav-sources").click()
        g = frame_with(page, lambda f: f.get_by_text("Ajouter une source").count() > 0, 60)
        ok["the sources view"] = g is not None
        page.wait_for_timeout(2000)
        page.screenshot(path="/out/news-3-sources.png")
        f.get_by_test_id("nav-all").click()
        f.get_by_role("button", name="Ajouter la catégorie").click()
        f.get_by_placeholder("Nouvelle catégorie").fill("Astronomie")
        f.get_by_placeholder("Nouvelle catégorie").press("Enter")
        ok["a tag is added and said so"] = frame_with(page, lambda f: "Astronomie" in f.get_by_test_id("notice").inner_text(), 60) is not None
        page.wait_for_timeout(8000)
        page.screenshot(path="/out/news-4-tag.png")
        f.get_by_test_id("nav-sources").click()
        page.wait_for_timeout(3000)
        f.get_by_role("button", name="Retirer la catégorie Astronomie").click()
        ok["and removed"] = frame_with(page, lambda f: "retirée" in f.get_by_test_id("notice").inner_text(), 60) is not None
for name, good in ok.items(): print("ok  " if good else "FAIL", name)
print("news:", all(ok.values())); sys.exit(0 if all(ok.values()) else 1)
