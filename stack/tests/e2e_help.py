"""Info pages: Drive's Connect & apps (WebDAV address, user, tools) and Photos' Phone & apps
(server address, store links). Usage: E2E_USER=alice python e2e_help.py"""
import sys
from playwright.sync_api import sync_playwright
sys.path.insert(0, "/tests")
from e2e_plugin import sign_in, D
from e2e_page import page_frame
ok = {}
with sync_playwright() as p:
    b = p.chromium.launch(); page = b.new_page(viewport={"width": 1400, "height": 900})
    sign_in(page); page.wait_for_timeout(1500)
    page.goto(f"https://mail.{D}/en/apps/drive/files/~help", wait_until="load")
    f = page_frame(page, "Connect & apps", 30); page.wait_for_timeout(2000)
    txt = f.locator("[data-testid=drive-help]").inner_text() if f else ""
    ok["drive webdav"] = f"https://dav.{D}" in txt
    ok["drive user"] = "alice" in txt
    ok["drive sftp/ftp not offered"] = txt.count("Not offered") == 2 and "sftp://" not in txt and "ftps://" not in txt
    page.screenshot(path="/out/help-drive.png")
    page.goto(f"https://mail.{D}/en/apps/photos/photos/apps", wait_until="load")
    f = page_frame(page, "Back up your phone", 30); page.wait_for_timeout(1500)
    txt = f.locator("[data-testid=photos-apps]").inner_text() if f else ""
    ok["photos server"] = f"https://photos.{D}" in txt
    ok["photos stores"] = "App Store" in txt and "Google Play" in txt
    page.screenshot(path="/out/help-photos.png")
    print(ok); print("help ok:", all(ok.values())); sys.exit(0 if all(ok.values()) else 1)
