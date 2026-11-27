"""Headless check: SFTPGo web client sign-in through Authelia (OIDC) with an LLDAP user."""
import os, sys
from playwright.sync_api import sync_playwright
D = os.environ["BASE_DOMAIN"]; USER = os.environ.get("E2E_USER", "alice"); PW = os.environ["TEST_USER_PASSWORD"]
with sync_playwright() as p:
    b = p.chromium.launch(); page = b.new_page(locale="en-US")      # SFTPGo's page fails on "en-US@posix"
    page.goto(f"https://files.{D}/web/client/login", wait_until="networkidle")
    page.locator("a, button").filter(has_text="OpenID").first.click()
    page.wait_for_url(f"https://auth.{D}/**", timeout=30000); page.wait_for_load_state("networkidle")
    page.fill("#username-textfield", USER); page.fill("#password-textfield", PW)
    page.click("#sign-in-button")
    page.wait_for_timeout(4000)
    if "consent" in page.url:
        page.screenshot(path="/out/files-consent.png")
        page.locator("#openid-consent-accept, button:has-text('Accept')").first.click()
    page.wait_for_timeout(5000)
    # The list shows ten rows a page: search for the file.
    page.get_by_placeholder("Search").press_sequentially("hello.txt", delay=30); page.wait_for_timeout(2000)
    page.screenshot(path=f"/out/files-{USER}.png")
    body = page.inner_text("body")
    print("url:", page.url.split("?")[0])
    ok = "hello.txt" in body
    print("file list shows hello.txt:", ok)
    b.close(); sys.exit(0 if ok else 1)
