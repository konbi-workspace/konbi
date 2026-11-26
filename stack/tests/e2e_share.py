"""Browser check of bulwark-sftpgo share links (M3), run after e2e_plugin.py:
the composer's picker inserts a link block; the link's public page asks for
the password; the Files page shares a file; the Shares page lists it and
revokes it."""
import os, re, sys, urllib.request, urllib.error
from playwright.sync_api import sync_playwright
sys.path.insert(0, os.path.dirname(__file__))
from e2e_plugin import sign_in, D
from e2e_page import page_frame
from e2e_m2 import button

def shot(page, n): page.screenshot(path=f"/out/share-{n}.png")

def status(url):
    class NoRedirect(urllib.request.HTTPRedirectHandler):
        def redirect_request(self, *a, **k): return None
    try: r = urllib.request.build_opener(NoRedirect).open(url); return r.status, ""
    except urllib.error.HTTPError as e: return e.code, e.headers.get("Location", "")

def main():
    with sync_playwright() as p:
        b = p.chromium.launch(); page = b.new_page(viewport={"width": 1400, "height": 950})
        sign_in(page); page.wait_for_timeout(2000)
        # composer: Share as links
        page.get_by_role("button", name=re.compile("^Compose")).first.click(); page.wait_for_timeout(2500)
        page.get_by_role("button", name=re.compile("^Attach")).last.click(); page.wait_for_timeout(800)
        page.get_by_text("From Drive").first.click()
        f = page_frame(page, "Tick the files")
        f.get_by_text("hello.txt", exact=True).first.click(); page.wait_for_timeout(300)
        button(page, f, "Share as links…").click(); page.wait_for_timeout(800); shot(page, "1-options")
        f.get_by_text("Put the password in the message").click()
        button(page, f, "Insert links").click(); page.wait_for_timeout(5000); shot(page, "2-inserted")
        body = page.get_by_role("textbox", name="Message").or_(page.locator("[aria-label=Message]")).first
        html = body.inner_html()
        m = re.search(r'href="(https://files\.[^"]+/web/client/pubshares/[A-Za-z0-9_-]+)"', html)
        print("link block in message:", bool(m), "| password shown:", "password:" in body.inner_text())
        if not m: sys.exit(1)
        code, loc = status(m.group(1))
        print("public page:", code, "->", loc.split("/")[-1][:40])
        public_ok = code == 302 and "/login" in loc
        # files page: share hello.txt
        page.goto(f"https://mail.{D}/en/apps/sftpgo/files/hello.txt", wait_until="load")
        f = page_frame(page, "hello.txt")
        f.get_by_role("button", name="File actions").click(); f.get_by_role("menuitem", name="Share link…").click(); page.wait_for_timeout(1200)
        d = page_frame(page, "Anyone with the link"); shot(page, "3-share-dialog")
        d.get_by_text("Protect with a password").click()          # off: open link
        button(page, d, "Create link").click(); page.wait_for_timeout(3000)
        d = page_frame(page, "Anyone with this link"); shot(page, "4-link")
        url = d.locator("input[readonly]").first.input_value()
        print("files page link:", url.split("/")[-1], "| opens:", status(url)[0])
        open_ok = status(url)[0] == 200
        button(page, d, "Close").click(); page.wait_for_timeout(800)
        # shares page: both listed, revoke the open one
        page.goto(f"https://mail.{D}/en/apps/sftpgo/files/~shares", wait_until="load")
        s = page_frame(page, "Bulwark - hello.txt"); shot(page, "5-shares")
        n = s.get_by_text("Bulwark - hello.txt").count()
        print("shares listed:", n)
        sid = url.split("/")[-1]
        for _ in range(n):
            s.get_by_role("button", name="Revoke").first.click(); page.wait_for_timeout(700)
            page.get_by_role("dialog").get_by_role("button", name="Revoke").click(); page.wait_for_timeout(2000)
        gone = status(url)[0]
        print("after revoke the link gives:", gone)
        shot(page, "6-revoked")
        # F3: a 12 MB attachment becomes a link
        import datetime
        page.goto(f"https://mail.{D}/en/mail/inbox", wait_until="load"); page.wait_for_timeout(3000)
        page.get_by_role("button", name=re.compile("^Compose")).first.click(); page.wait_for_timeout(2500)
        page.locator("input[type=file]").first.set_input_files(files=[{"name": "big.bin", "mimeType": "application/octet-stream", "buffer": b"x" * (12 * 1024 * 1024)}])
        o = page_frame(page, "Put it in Drive"); shot(page, "7-offer")
        print("large-file offer:", o is not None)
        button(page, o, "Upload and share").click(); page.wait_for_timeout(15000); shot(page, "8-offloaded")
        body = page.locator("[aria-label=Message]").first
        offloaded = "big.bin" in body.inner_text() and "pubshares" in body.inner_html()
        day = datetime.date.today().isoformat()
        from e2e_m2 import dav
        stored = dav(f"/Mail%20attachments/{day}/big.bin")
        print("link in message:", offloaded, "| file in SFTPGo:", stored)
        dav("/Mail%20attachments/", "DELETE")
        page.goto(f"https://mail.{D}/en/apps/sftpgo/files/~shares", wait_until="load")
        s = page_frame(page, "Bulwark - big.bin")
        if s:
            s.get_by_role("button", name="Revoke").first.click(); page.wait_for_timeout(700)
            page.get_by_role("dialog").get_by_role("button", name="Revoke").click(); page.wait_for_timeout(1500)
        ok = public_ok and open_ok and n >= 2 and gone != 200 and offloaded and stored == 200
        print("share ok:", ok)
        b.close(); sys.exit(0 if ok else 1)

if __name__ == "__main__":
    main()
