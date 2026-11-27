"""Photos upload from the menu header (1.0.2): from People (no upload there) the file goes
to the timeline, which opens. Cleans up. Usage: E2E_USER=alice python e2e_photos_upload_menu.py"""
import re, sys, time
from playwright.sync_api import sync_playwright
sys.path.insert(0, "/tests")
from e2e_plugin import sign_in, D
from e2e_page import page_frame
from e2e_photos_app import png
with sync_playwright() as p:
    page = p.chromium.launch().new_page(viewport={"width": 1400, "height": 900})
    sign_in(page); page.wait_for_timeout(1500)
    page.goto(f"https://mail.{D}/en/apps/photos/photos/people", wait_until="load")
    f = page_frame(page, "People", 30); page.wait_for_timeout(1500)
    page.screenshot(path="/out/upload-menu.png")
    name = f"menu-{int(time.time())}.png"
    f.locator("[data-testid=photos-upload-input]").set_input_files(files=[{"name": name, "mimeType": "image/png", "buffer": png(int(time.time()) % 256, int(time.time() // 256) % 256, 70)}])
    done = False
    for _ in range(120):
        if re.search(r"1 uploaded|already", page.locator("body").inner_text()): done = True; break
        page.wait_for_timeout(250)
    on_timeline = "/apps/photos/photos" in page.url and "people" not in page.url
    print({"uploaded": done, "timeline opened": on_timeline})
    f = page_frame(page, "Photos", 10)
    first = f.locator("[data-testid=photo-tile]").first; first.hover(); first.locator("[data-testid=tile-check]").click()
    f.locator("[data-testid=sel-delete]").click(); page.wait_for_timeout(1500)
    ok = done and on_timeline; print("upload menu ok:", ok); sys.exit(0 if ok else 1)
