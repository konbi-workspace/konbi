"""Browser check of bulwark-sftpgo F5 (run after e2e_plugin.py): Options >
Request files... inserts an upload link; a logged-out browser uploads a file
through it; the file lands in the request folder."""
import os, re, sys, time, urllib.parse
from playwright.sync_api import sync_playwright
sys.path.insert(0, os.path.dirname(__file__))
from e2e_plugin import sign_in, D
from e2e_page import page_frame
from e2e_m2 import button, dav

NAME = f"request check {int(time.time())}"

def main():
    with sync_playwright() as p:
        b = p.chromium.launch(); page = b.new_page(viewport={"width": 1400, "height": 950})
        sign_in(page); page.wait_for_timeout(2000)
        page.get_by_role("button", name=re.compile("^Compose")).first.click(); page.wait_for_timeout(2500)
        page.get_by_role("button", name=re.compile("^Options")).last.click(); page.wait_for_timeout(800)
        page.get_by_text("Request files…").first.click()
        f = page_frame(page, "Make an upload link")
        f.locator("input").first.fill(NAME)
        f.get_by_text("Protect with a password").click()
        button(page, f, "Insert upload link").click(); page.wait_for_timeout(4000)
        page.screenshot(path="/out/request-1-inserted.png")
        m = re.search(r'href="(https://files\.[^"]+/upload)"', page.locator("[aria-label=Message]").first.inner_html())
        print("upload link in message:", bool(m))
        if not m: sys.exit(1)
        # a stranger, not signed in anywhere
        guest = b.new_context().new_page()
        guest.goto(m.group(1), wait_until="networkidle"); guest.screenshot(path="/out/request-2-guest.png")
        guest.set_input_files("input[type=file]", files=[{"name": "from-guest.txt", "mimeType": "text/plain", "buffer": b"hello from outside"}])
        guest.wait_for_timeout(800)
        guest.get_by_role("button", name=re.compile("^(Save|Upload)$", re.I)).last.click(); guest.wait_for_timeout(4000)
        guest.screenshot(path="/out/request-3-uploaded.png")
        folder = "/Mail%20attachments/Requests/" + urllib.parse.quote(NAME)
        got = dav(folder + "/from-guest.txt")
        print("guest's file in the request folder:", got)
        dav(folder + "/", "DELETE")
        page.goto(f"https://mail.{D}/en/apps/sftpgo/files/~uploads", wait_until="load")
        s = page_frame(page, "upload to")
        if s:
            s.get_by_role("button", name="Revoke").first.click(); page.wait_for_timeout(700)
            page.get_by_role("dialog").get_by_role("button", name="Revoke").click(); page.wait_for_timeout(1500)
        ok = got == 200
        print("request ok:", ok)
        b.close(); sys.exit(0 if ok else 1)

if __name__ == "__main__":
    main()
