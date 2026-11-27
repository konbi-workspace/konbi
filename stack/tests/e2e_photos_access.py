"""Photos access (bulwark-immich #12): someone outside `files` can't sign in to Immich with
konbi (Authelia's files-only policy). Usage: E2E_USER=bob python e2e_photos_access.py; E2E_USER=alice EXPECT=allowed …"""
import os, re, sys
from playwright.sync_api import sync_playwright
D = os.environ["BASE_DOMAIN"]; USER = os.environ.get("E2E_USER", "bob"); PW = os.environ["TEST_USER_PASSWORD"]
with sync_playwright() as p:
    page = p.chromium.launch().new_page()
    page.goto(f"https://photos.{D}/auth/login", wait_until="networkidle")
    page.get_by_role("button", name=re.compile("konbi", re.I)).click()
    page.wait_for_url(re.compile(r"auth\."), timeout=30000)
    page.locator("#username-textfield").fill(USER); page.locator("#password-textfield").fill(PW)
    page.locator("#sign-in-button").click(); page.wait_for_timeout(6000)
    if "/consent/" in page.url:
        page.get_by_role("button", name=re.compile("accept", re.I)).click(); page.wait_for_timeout(6000)
    denied = "access_denied" in page.url
    signed_in = page.url.startswith(f"https://photos.{D}") and "/auth/login" not in page.url
    page.screenshot(path="/out/access.png"); print("url:", page.url[:90])
    want_denied = os.environ.get("EXPECT", "denied") == "denied"
    ok = denied if want_denied else signed_in
    print(f"{USER} {'refused' if denied else 'signed in' if signed_in else 'unclear'}; photos access ok:", ok); sys.exit(0 if ok else 1)
