"""Automatic mail sorting (wiki decision 52): the AI plugin adds the sorting labels to
alice's tags, its Settings section shows the switch, and turning it off and on again works.
(The server-side labelling itself is checked over IMAP by scripts/test.sh.)
Usage: python e2e_ai_sorting.py"""
import re, sys
from playwright.sync_api import sync_playwright
sys.path.insert(0, "/tests")
from e2e_plugin import sign_in, D
from e2e_page import page_frame
plugin_frame = lambda page: page_frame(page, "Sort my new emails", 20)

ok = {}
def wait(fn, t=30, page=None):
    for _ in range(t * 4):
        try:
            if fn(): return True
        except Exception: pass
        page.wait_for_timeout(250)
    return False

with sync_playwright() as p:
    page = p.chromium.launch().new_page(viewport={"width": 1400, "height": 900})
    sign_in(page); page.wait_for_timeout(1500)
    page.goto(f"https://mail.{D}/en/settings", wait_until="load"); page.wait_for_timeout(4000)
    page.get_by_text(re.compile(r"^Add-ons$")).first.click(); page.wait_for_timeout(1500)
    page.get_by_text("AI", exact=True).first.click(); page.wait_for_timeout(3000)
    page.screenshot(path="/out/ai-settings-nav.png")
    f = plugin_frame(page)
    ok["section"] = bool(f) and wait(lambda: f.locator("[data-testid=sort-state]").count() == 1, 20, page)
    if ok["section"]:
        st = lambda: f.locator("[data-testid=sort-state]").get_attribute("data-on")
        if st() == "0":   # an earlier run stopped half-way: start from "on"
            f.get_by_role("switch").first.click(); wait(lambda: st() == "1", 10, page)
        ok["on"] = st() == "1"
        page.screenshot(path="/out/ai-settings.png")
        f.get_by_role("switch").first.click()
        ok["turned off"] = wait(lambda: st() == "0", 10, page)
        page.reload(wait_until="load"); page.wait_for_timeout(4000)
        page.get_by_text(re.compile(r"^Add-ons$")).first.click(); page.wait_for_timeout(1500)
        page.get_by_text("AI", exact=True).first.click(); page.wait_for_timeout(3000)
        f = plugin_frame(page)
        ok["off is kept"] = wait(lambda: f.locator("[data-testid=sort-state]").get_attribute("data-on") == "0", 20, page)
        f.get_by_role("switch").first.click()
        ok["back on"] = wait(lambda: f.locator("[data-testid=sort-state]").get_attribute("data-on") == "1", 10, page)
    page.goto(f"https://mail.{D}/en", wait_until="load")
    ok["labels in tags"] = wait(lambda: "Action needed" in page.locator("body").inner_text() and "Newsletters" in page.locator("body").inner_text(), 40, page)
    page.screenshot(path="/out/ai-tags.png")
    print(ok); print("ai sorting ok:", all(ok.values()))
    sys.exit(0 if all(ok.values()) else 1)
