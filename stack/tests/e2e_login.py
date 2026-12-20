"""The one sign-in (README, "Signing in"): the webmail sends to Authelia and comes back to the
inbox; Drive's and Photos' own web start pages lead into the webmail; signing out ends the
Authelia session too. Run inside the playwright image (see scripts/test.sh)."""
import os, re, sys; sys.path.insert(0, os.path.dirname(__file__))
from playwright.sync_api import sync_playwright
import e2e_plugin
from e2e_plugin import sign_in, D

MAIL = re.compile(rf"https://mail\.{re.escape(D)}/([a-z]{{2}}/)?mail/")
ok = {}
with sync_playwright() as p:
    context = p.chromium.launch().new_context(viewport={"width": 1280, "height": 900}, locale="en-US")
    page = context.new_page()
    page.goto(f"https://mail.{D}/en/login")
    page.wait_for_url(f"https://auth.{D}/**", timeout=30000); page.wait_for_load_state("networkidle")
    ok["no password form in the webmail"] = page.url.startswith(f"https://auth.{D}/")
    page.screenshot(path="/out/1-authelia.png")
    sign_in(page); page.wait_for_timeout(6000)
    page.screenshot(path="/out/2-inbox.png")
    ok["signed in to the inbox"] = "Inbox" in page.inner_text("body")
    page.reload(); page.wait_for_timeout(5000)
    ok["still signed in after a reload"] = bool(MAIL.search(page.url))
    # The webmail session gone but Authelia's kept: back in without a password.
    context.clear_cookies(name=re.compile("^jmap_"))
    page.evaluate("localStorage.clear(); sessionStorage.clear()")
    page.goto(f"https://mail.{D}/en/login"); page.wait_for_url(MAIL, timeout=60000)
    ok["silent while the Authelia session lasts"] = True
    def arrives(url, pattern):
        page.goto(url, wait_until="commit")
        page.wait_for_url(re.compile(pattern), wait_until="commit", timeout=45000)
        return True
    mail = rf"^https://mail\.{re.escape(D)}/([a-z]{{2}}/)?"
    ok["files web page leads to Drive"] = arrives(f"https://files.{D}/web/client/login", mail + "apps/drive")
    page.wait_for_timeout(4000); page.screenshot(path="/out/drive.png")
    ok["Drive shows the files"] = any("My files" in f.inner_text("body", timeout=2000) for f in page.frames if "frame=slot" in f.url)
    ok["photos start page leads to Photos"] = arrives(f"https://photos.{D}/", mail + "apps/photos")
    page.wait_for_timeout(5000); page.screenshot(path="/out/photos.png")
    # (an account's first visit opens Immich's welcome pages)
    ok["Photos' own web signs in by itself"] = arrives(f"https://photos.{D}/auth/login", rf"^https://photos\.{re.escape(D)}/(photos|auth/onboarding)")
    page.goto(f"https://mail.{D}/en/mail"); page.wait_for_timeout(5000)
    page.get_by_test_id("account-switcher").first.click()
    page.get_by_text(re.compile("^(Sign out|Log out)", re.I)).first.click()
    page.wait_for_timeout(1500)
    confirm = page.get_by_role("button", name=re.compile("^(Sign out|Log out)$", re.I))
    if confirm.count() and confirm.last.is_visible(): confirm.last.click()
    page.wait_for_url(f"https://auth.{D}/**", timeout=45000); page.wait_for_selector("#password-textfield", timeout=30000)
    page.screenshot(path="/out/3-signed-out.png")
    ok["sign-out ends on Authelia's page"] = page.locator("#password-textfield").count() == 1
    page.goto(f"https://mail.{D}/en/mail"); page.wait_for_url(f"https://auth.{D}/**", timeout=45000)
    ok["and the mailbox asks for a password again"] = True
for name, good in ok.items(): print("ok  " if good else "FAIL", name)
print("one sign-in:", all(ok.values())); sys.exit(0 if all(ok.values()) else 1)
