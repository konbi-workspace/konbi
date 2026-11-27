"""Photos: "Connect Photos" as a person (approve page behind Authelia, click Allow), then the
timeline shows that person's own Immich library. Usage: E2E_USER=bob python e2e_photos_connect.py"""
import re, sys
from playwright.sync_api import sync_playwright
sys.path.insert(0, "/tests")
from e2e_plugin import sign_in, D, USER, PW
from e2e_page import page_frame

def text(f): return f.locator("body").inner_text()

def frame(page):
    for _ in range(60):
        f = page_frame(page, "Photos")
        if f and (f.locator("[data-testid=photos-connect]").count() or f.locator("[data-testid=photos-scroll]").count()
                  or f.get_by_text(re.compile(r"\d+ items")).count()): return f
        page.wait_for_timeout(250)
    sys.exit("Photos page didn't load")

import time
_t0 = time.time()
def log(*a): print(f"[{time.time()-_t0:5.1f}s]", *a, flush=True)

def main():
    with sync_playwright() as p:
        b = p.chromium.launch(); ctx = b.new_context(viewport={"width": 1300, "height": 850}); page = ctx.new_page()
        sign_in(page); page.wait_for_timeout(1500)
        page.goto(f"https://mail.{D}/en/apps/photos/photos", wait_until="load")
        f = frame(page)
        if f.get_by_role("button", name="Disconnect").count():           # start clean
            f.get_by_role("button", name="Disconnect").click(); page.wait_for_timeout(3000); f = frame(page)
        log("before:", text(f)[:160].replace("\n", " | "))
        f.get_by_role("button", name="Connect Photos").click(); page.wait_for_timeout(1500)
        with ctx.expect_page(timeout=20000) as new_tab:
            page.get_by_role("dialog").get_by_role("button", name=re.compile("^(Continue|Connect)$")).click()
        log("dialog ok"); tab = new_tab.value; tab.wait_for_load_state("networkidle"); page.wait_for_timeout(1000)
        code = re.search(r"code ([A-Z0-9]{4}-[A-Z0-9]{4})", text(frame(page)))
        log("tab", tab.url[:80])
        if "auth." in tab.url:
            tab.fill("#username-textfield", USER); tab.fill("#password-textfield", PW); tab.click("#sign-in-button")
            tab.wait_for_url(f"https://photos.{D}/konbi-connect/approve**", timeout=30000)
        page_code = tab.locator(".code").inner_text()
        log("tab url", tab.url[:80]); log("code in Bulwark:", code.group(1) if code else None, "| on approve page:", page_code)
        tab.screenshot(path="/out/photos-approve.png")
        tab.get_by_role("button", name="Allow").click(); tab.wait_for_load_state()
        print("approve page:", tab.locator("h1").inner_text())
        ok_items = False
        for _ in range(40):
            page.wait_for_timeout(500); f = page_frame(page, "Photos")
            if f and f.get_by_text(re.compile(r"^\d+ items$")).count(): ok_items = True; break
        t = text(f) if f else ""
        print("after:", t[:160].replace("\n", " | "))
        page.screenshot(path="/out/photos-connected.png")
        ok = bool(code) and code.group(1) == page_code and ok_items and USER in t
        print("photos connect ok:", ok)
        sys.exit(0 if ok else 1)

if __name__ == "__main__":
    main()
