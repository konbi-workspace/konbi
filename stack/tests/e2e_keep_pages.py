"""Plugin pages kept loaded (konbi21), with Drive as alice: open Connect & apps, go to Calendar and to
Mail, come back by the menu. The same frame, at the same place, with no second start; and
choosing Drive while in Drive goes to Home. Reads only. Screenshot into /out."""
import re, sys
from playwright.sync_api import sync_playwright
sys.path.insert(0, "/tests")
from e2e_plugin import sign_in, D
from e2e_page import page_frame

ok = {}

def menu(page):
    page.locator('[data-plugin-page-link="drive/files"]').first.click()

def app(page, name):
    page.get_by_role("link", name=re.compile(f"^{name}")).first.click()

def drive_frames(page):
    return [fr for fr in page.frames if "frame=slot" in fr.url and fr.evaluate("() => !!window.konbiMark")]

with sync_playwright() as p:
    browser = p.chromium.launch()
    page = browser.new_page(viewport={"width": 1400, "height": 900})
    sign_in(page); page.wait_for_timeout(2000)
    page.goto(f"https://mail.{D}/en/apps/drive/files", wait_until="load")
    f = page_frame(page, "Connect & apps", 40)
    assert f, "Drive didn't open"
    f.get_by_text("Connect & apps", exact=True).first.click(); page.wait_for_timeout(2500)
    left = page.url
    ok["a place inside Drive"] = "/apps/drive/files/" in left
    f.evaluate("() => { window.konbiMark = 1 }")
    app(page, "Calendar"); page.wait_for_timeout(2500)
    kept = page.locator('[data-plugin-page="drive/files"]')
    ok["kept out of sight"] = "/calendar" in page.url and kept.count() == 1 and not kept.is_visible() and len(drive_frames(page)) == 1
    app(page, "Mail"); page.wait_for_timeout(2500)
    ok["still there from Mail"] = len(drive_frames(page)) == 1
    ok["title is Mail's"] = "Drive" not in page.title()
    menu(page); page.wait_for_timeout(1500)
    ok["the menu returns to the place"] = page.url == left
    ok["same frame"] = len(drive_frames(page)) == 1 and kept.is_visible()
    page.screenshot(path="/out/keep-pages.png")
    menu(page); page.wait_for_timeout(1500)
    ok["chosen again: Home"] = page.url.rstrip("/").endswith("/apps/drive/files") and len(drive_frames(page)) == 1
    browser.close()
print(ok); print("kept pages ok:", len(ok) == 7 and all(ok.values()))
sys.exit(0 if len(ok) == 7 and all(ok.values()) else 1)
