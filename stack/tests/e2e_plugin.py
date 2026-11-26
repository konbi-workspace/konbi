"""Headless check of the bulwark-sftpgo plugin: sign in to Bulwark, open the plugin's
settings section, connect with an SFTPGo API key (E2E_SFTPGO_KEY) and see the home folder."""
import os, re, sys
from playwright.sync_api import sync_playwright

D = os.environ["BASE_DOMAIN"]; USER = os.environ.get("E2E_USER", "alice")
PW = os.environ["TEST_USER_PASSWORD"]; KEY = os.environ.get("E2E_SFTPGO_KEY", "")
STEP = os.environ.get("E2E_STEP", "connect")

def sign_in(page):
    page.goto(f"https://mail.{D}/en/login", wait_until="networkidle")
    page.locator("button, a").filter(has_text="SSO").first.click()
    page.wait_for_url(f"https://stalwart.{D}/**", timeout=30000); page.wait_for_load_state("networkidle")
    page.locator("input[type=email]:visible, input[type=text]:visible").first.fill(USER)
    pw = page.locator("input[type=password]:visible")
    if pw.count() == 0:
        page.keyboard.press("Enter"); page.wait_for_timeout(1500); pw = page.locator("input[type=password]:visible")
    pw.first.fill(PW); page.keyboard.press("Enter")
    page.wait_for_url(f"https://mail.{D}/*/mail/**", timeout=45000)

def plugin_frame(page):
    for f in page.frames:
        if f == page.main_frame: continue
        try:
            if "SFTPGo" in f.inner_text("body", timeout=500): return f
        except Exception: pass
    return None

with sync_playwright() as p:
    b = p.chromium.launch(); page = b.new_page(viewport={"width": 1280, "height": 900})
    sign_in(page)
    page.goto(f"https://mail.{D}/en/settings", wait_until="load"); page.wait_for_timeout(4000)
    nav = page.get_by_text(re.compile(r"^(Add-ons|Plugins|Extensions)$")).first
    if nav.count(): nav.click(); page.wait_for_timeout(1500)
    sftp = page.get_by_text("SFTPGo", exact=True).first
    if sftp.count(): sftp.click(); page.wait_for_timeout(3000)
    page.screenshot(path="/out/plugin-1-settings.png", full_page=True)
    f = plugin_frame(page)
    print("plugin section:", "found" if f else "missing")
    if not f: print(page.inner_text("body")[:1500]); sys.exit(1)
    print("section text:", " | ".join(f.inner_text("body").split("\n"))[:300])
    if STEP == "connect" and KEY:
        f.get_by_role("button", name=re.compile("Connect")).first.click(); page.wait_for_timeout(1500)
        page.screenshot(path="/out/plugin-2-dialog.png")
        dialog = page.get_by_role("dialog")
        dialog.locator("input[type=password]").fill(KEY)
        dialog.get_by_role("button", name=re.compile("^Connect$")).click()
        page.wait_for_timeout(4000)
        page.screenshot(path="/out/plugin-3-connected.png", full_page=True)
        f = plugin_frame(page)
        text = f.inner_text("body") if f else ""
        print("after connect:", " | ".join(text.split("\n"))[:300])
        ok = "Connected to SFTPGo" in text
        print("plugin connected:", ok)
        sys.exit(0 if ok else 1)
    b.close()
