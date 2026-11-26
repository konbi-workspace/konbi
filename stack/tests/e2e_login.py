"""Headless check: sign in to Bulwark through Stalwart's OAuth page with an LLDAP user,
then confirm the inbox loads. Run inside the playwright image (see scripts/test.sh)."""
import os, sys
from playwright.sync_api import sync_playwright

D = os.environ["BASE_DOMAIN"]; USER = os.environ.get("E2E_USER", "alice"); PW = os.environ["TEST_USER_PASSWORD"]
with sync_playwright() as p:
    b = p.chromium.launch()
    page = b.new_page()
    def log(resp):
        if "/api/auth" in resp.url or "/auth/token" in resp.url or "/token" in resp.url:
            try: body = resp.text()[:300]
            except Exception: body = ""
            print("NET", resp.status, resp.request.method, resp.url.split("?")[0], body)
    page.on("response", log)
    page.on("console", lambda m: print("CONSOLE", m.type, m.text[:300]) if m.type in ("error", "warning") else None)
    page.goto(f"https://mail.{D}/en/login", wait_until="networkidle")
    btn = page.locator("button, a").filter(has_text="SSO")
    if btn.count() == 0:
        page.screenshot(path="/out/1-login.png"); sys.exit("no SSO button on the login page")
    btn.first.click()
    page.wait_for_url(f"https://stalwart.{D}/**", timeout=30000)
    page.wait_for_load_state("networkidle")
    page.screenshot(path="/out/2-stalwart-login.png")
    user_in = page.locator("input[type=email]:visible, input[name*=user i]:visible, input[type=text]:visible").first
    user_in.fill(USER)
    pw_in = page.locator("input[type=password]:visible")
    if pw_in.count() == 0:  # two-step form
        page.keyboard.press("Enter"); page.wait_for_timeout(1500)
        pw_in = page.locator("input[type=password]:visible")
    pw_in.first.fill(PW); page.keyboard.press("Enter")
    page.wait_for_timeout(3000)
    # consent screen, if any
    for label in ["Allow", "Authorize", "Approve", "Accept", "Continue"]:
        c = page.get_by_role("button", name=label)
        if c.count(): c.first.click(); break
    page.wait_for_url(f"https://mail.{D}/**", timeout=45000)
    page.wait_for_timeout(6000)
    page.screenshot(path="/out/3-bulwark.png", full_page=False)
    body = page.inner_text("body")
    ok = "stack test" in body or "Inbox" in body
    print("url:", page.url); print("inbox visible:", ok)
    b.close()
    sys.exit(0 if ok else 1)
