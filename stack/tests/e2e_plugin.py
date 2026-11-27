"""Headless check of the bulwark-sftpgo plugin: sign in to Bulwark, open Settings > Add-ons >
SFTPGo and connect. Default: the sign-in flow (approve page behind Authelia, click Allow).
With E2E_SFTPGO_KEY set and E2E_MODE=key: paste an admin-issued key instead."""
import os, re, sys
from playwright.sync_api import sync_playwright

D = os.environ["BASE_DOMAIN"]; USER = os.environ.get("E2E_USER", "alice")
PW = os.environ["TEST_USER_PASSWORD"]; KEY = os.environ.get("E2E_SFTPGO_KEY", "")
MODE = os.environ.get("E2E_MODE", "signin")

def sign_in(page):
    page.goto(f"https://mail.{D}/en/login", wait_until="networkidle")
    page.locator("button, a").filter(has_text="SSO").first.click()
    page.wait_for_url(f"https://stalwart.{D}/**", timeout=30000); page.wait_for_load_state("networkidle")
    page.locator("input[type=email]:visible, input[type=text]:visible").first.fill(USER)
    pw = page.locator("input[type=password]:visible")
    if pw.count() == 0:
        page.keyboard.press("Enter"); page.wait_for_timeout(1500); pw = page.locator("input[type=password]:visible")
    pw.first.fill(PW); page.keyboard.press("Enter")
    # First sign-in to Bulwark: Stalwart asks once to allow it.
    for _ in range(60):
        if re.search(r"/([a-z]{2}/)?mail/", page.url): break
        allow = page.get_by_role("button", name="Allow", exact=True)
        if allow.count() and allow.first.is_visible(): allow.first.click()
        page.wait_for_timeout(500)
    page.wait_for_url(re.compile(r"/([a-z]{2}/)?mail/"), timeout=45000)

def plugin_frame(page):
    for f in page.frames:
        if f == page.main_frame: continue
        try:
            if "Drive" in f.inner_text("body", timeout=500): return f
        except Exception: pass
    return None

def text_of(f):
    return " | ".join(t for t in f.inner_text("body").split("\n") if t.strip()) if f else ""

def main():
    with sync_playwright() as p:
        b = p.chromium.launch(); ctx = b.new_context(viewport={"width": 1280, "height": 900}); page = ctx.new_page()
        sign_in(page)
        page.goto(f"https://mail.{D}/en/settings", wait_until="load"); page.wait_for_timeout(4000)
        page.get_by_text(re.compile(r"^Add-ons$")).first.click(); page.wait_for_timeout(1500)
        page.get_by_text("Drive", exact=True).first.click(); page.wait_for_timeout(3000)
        f = plugin_frame(page)
        print("plugin section:", "found" if f else "missing")
        if not f: sys.exit(1)
        print("before:", text_of(f)[:200])
        if "Connected to SFTPGo" in text_of(f):        # start clean
            f.get_by_role("button", name="Disconnect").click(); page.wait_for_timeout(3000); f = plugin_frame(page)
        if MODE == "key":
            f.get_by_role("button", name="Use an API key").click(); page.wait_for_timeout(1500)
            dialog = page.get_by_role("dialog"); dialog.locator("input[type=password]").fill(KEY)
            dialog.get_by_role("button", name=re.compile("^Connect$")).click()
        else:
            f.get_by_role("button", name=re.compile("^Connect")).first.click(); page.wait_for_timeout(1500)
            page.screenshot(path="/out/plugin-2-dialog.png")
            with ctx.expect_page(timeout=20000) as new_tab:
                page.get_by_role("dialog").get_by_role("button", name=re.compile("^(Continue|Connect)$")).click()
            tab = new_tab.value; tab.wait_for_load_state("networkidle")
            page.wait_for_timeout(1000); f = plugin_frame(page)
            print("waiting:", text_of(f)[:220])
            code = re.search(r"code ([A-Z0-9]{4}-[A-Z0-9]{4})", text_of(f))
            if "auth." in tab.url:                     # Authelia sign-in first
                tab.fill("#username-textfield", USER); tab.fill("#password-textfield", PW); tab.click("#sign-in-button")
                tab.wait_for_url(f"https://files.{D}/konbi-connect/approve**", timeout=30000)
            tab.screenshot(path="/out/plugin-approve.png")
            page_code = tab.locator(".code").inner_text()
            print("code in Bulwark:", code.group(1) if code else None, "| on approve page:", page_code)
            if not code or code.group(1) != page_code: sys.exit("codes differ")
            tab.get_by_role("button", name="Allow").click(); tab.wait_for_load_state()
            print("approve page:", tab.locator("h1").inner_text())
        page.wait_for_timeout(6000)
        page.screenshot(path="/out/plugin-3-connected.png")
        f = plugin_frame(page); text = text_of(f)
        print("after:", text[:220])
        ok = "Connected to Drive" in text
        print("plugin connected:", ok)
        b.close(); sys.exit(0 if ok else 1)


if __name__ == "__main__":
    main()
