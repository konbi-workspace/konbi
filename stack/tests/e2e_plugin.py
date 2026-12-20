"""Drive connects by itself: sign in to Bulwark, open the Drive app and find the files (the
key is handed out by provision.py, nobody clicks Connect). Other checks import sign_in and
D from here."""
import os, re, sys
from playwright.sync_api import sync_playwright

D = os.environ["BASE_DOMAIN"]; USER = os.environ.get("E2E_USER", "alice")
PW = os.environ["TEST_USER_PASSWORD"]

def sign_in(page):
    """The one sign-in: the webmail sends to Authelia's page and comes back signed in."""
    page.goto(f"https://mail.{D}/en/login", wait_until="load")
    page.wait_for_url(f"https://auth.{D}/**", timeout=30000)
    # Typing before the page has its session loses the sign-in (only a script is that fast).
    page.wait_for_load_state("networkidle")
    page.locator("#username-textfield").fill(USER)
    page.locator("#password-textfield").fill(PW)
    page.locator("#sign-in-button").click()
    page.wait_for_url(re.compile(rf"https://mail\.{re.escape(D)}/([a-z]{{2}}/)?mail/"), timeout=60000)

def main():
    with sync_playwright() as p:
        b = p.chromium.launch(); page = b.new_context(viewport={"width": 1280, "height": 900}).new_page()
        sign_in(page)
        page.goto(f"https://mail.{D}/en/apps/drive/files", wait_until="load")
        connected = False
        for _ in range(80):
            page.wait_for_timeout(500)
            for f in page.frames:
                try:   # the tree of folders is only drawn once Drive is connected
                    if "frame=slot" in f.url and "My files" in f.inner_text("body", timeout=500): connected = True
                except Exception: pass
            if connected: break
        page.screenshot(path="/out/plugin-connected.png")
        print("plugin connected by itself:", connected)
        b.close(); sys.exit(0 if connected else 1)


if __name__ == "__main__":
    main()
