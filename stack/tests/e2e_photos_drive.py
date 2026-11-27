"""Drive and Photos (bulwark-immich F10): Add to Drive from Photos puts the original in
Drive's Photos folder; Add to Photos on that file in Drive finds it's already there.
Usage: E2E_USER=alice python e2e_photos_drive.py"""
import re, sys, urllib.parse
from playwright.sync_api import sync_playwright
sys.path.insert(0, "/tests")
from e2e_plugin import sign_in, D
from e2e_page import page_frame, dav

ok = {}

def toast(page, text, t=40):
    for _ in range(t * 4):
        m = re.search(text, page.locator("body").inner_text(), re.I)
        if m: return m
        page.wait_for_timeout(250)
    return None

def main():
    with sync_playwright() as p:
        b = p.chromium.launch(); page = b.new_page(viewport={"width": 1400, "height": 900})
        sign_in(page); page.wait_for_timeout(1500)
        print("reset Photos folder", dav("/Photos/", "DELETE"))
        page.goto(f"https://mail.{D}/en/apps/photos/photos", wait_until="load")
        f = None
        for _ in range(80):
            f = page_frame(page, "Photos", 2)
            if f and f.locator("[data-testid=photo-tile][data-loaded='1']").count(): break
            page.wait_for_timeout(250)
        t = f.locator("[data-testid=photo-tile]").nth(3); t.hover(); t.locator("[data-testid=tile-check]").click()
        f.locator("[data-testid=sel-drive]").click()
        ok["copied"] = bool(toast(page, r"Copied to Drive, in Photos"))
        listing = None
        # Which file landed: the newest in Drive's Photos folder.
        page.goto(f"https://mail.{D}/en/apps/drive/files/Photos", wait_until="load")
        d = page_frame(page, "Photos", 30); page.wait_for_timeout(2500)
        names = [n for n in re.findall(r"[\w\-. ()]+\.(?:png|jpe?g|webp|heic|mp4|mov)", d.locator("body").inner_text(), re.I)]
        print("Drive Photos folder:", names[:6])
        ok["in Drive"] = bool(names)
        name = names[0].strip() if names else ""
        page.goto(f"https://mail.{D}/en/apps/drive/files/Photos/{urllib.parse.quote(name)}", wait_until="load")
        d = page_frame(page, name, 30); page.wait_for_timeout(1500)
        d.get_by_role("button", name="File actions").click()
        d.get_by_role("menuitem", name="Add to Photos").click()
        ok["already in Photos"] = bool(toast(page, r"already in Photos"))
        st = dav("/Photos/" + urllib.parse.quote(name), "DELETE")
        print("cleanup", name, st)
        print(ok)
        print("photos drive ok:", all(ok.values()))
        sys.exit(0 if all(ok.values()) else 1)

if __name__ == "__main__":
    main()
