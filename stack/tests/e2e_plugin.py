"""Drive connects by itself: sign in to Bulwark, open Settings > Add-ons > Drive and find it
connected; disconnect, come back, connected again (the key is handed out by provision.py,
nobody clicks Connect). Other checks import sign_in and the helpers from here."""
import os, re, sys
from playwright.sync_api import sync_playwright

D = os.environ["BASE_DOMAIN"]; USER = os.environ.get("E2E_USER", "alice")
PW = os.environ["TEST_USER_PASSWORD"]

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

def drive_settings(page):
    page.goto(f"https://mail.{D}/en/settings", wait_until="load"); page.wait_for_timeout(4000)
    page.get_by_text(re.compile(r"^Add-ons$")).first.click(); page.wait_for_timeout(1500)
    page.get_by_text("Drive", exact=True).first.click()
    for _ in range(40):
        page.wait_for_timeout(500); f = plugin_frame(page)
        if "Connected to Drive" in text_of(f): return f
    return plugin_frame(page)

def main():
    with sync_playwright() as p:
        b = p.chromium.launch(); page = b.new_context(viewport={"width": 1280, "height": 900}).new_page()
        sign_in(page)
        f = drive_settings(page); first = "Connected to Drive" in text_of(f)
        page.screenshot(path="/out/plugin-connected.png")
        again = False
        if first:
            f.get_by_role("button", name="Disconnect").click(); page.wait_for_timeout(3000)
            again = "Connected to Drive" in text_of(drive_settings(page))
        print("connected by itself:", first, "| after disconnecting:", again)
        ok = first and again
        print("plugin connected:", ok)
        b.close(); sys.exit(0 if ok else 1)


if __name__ == "__main__":
    main()
