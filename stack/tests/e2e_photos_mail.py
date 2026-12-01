"""Photos and mail (bulwark-immich F11-F13): Attach > From Photos (resized), Options > Share a
Photos album (a link in the message), send to self, then Save to Photos on an attachment and
Save pictures to Photos on the message. Cleans up the copies it saves.
Usage: E2E_USER=alice python e2e_photos_mail.py"""
import re, sys, time
from playwright.sync_api import sync_playwright
sys.path.insert(0, "/tests")
from e2e_plugin import sign_in, D, USER
from e2e_page import page_frame

SUBJECT = f"Photos e2e {int(time.time())}"
ok = {}

def shot(page, n): page.screenshot(path=f"/out/pm-{n}.png")

def frame_with(page, needle, t=20):
    for _ in range(t * 4):
        for f in page.frames:
            if "frame=slot" not in f.url: continue
            try:
                if needle in f.inner_text("body", timeout=300): return f
            except Exception: pass
        page.wait_for_timeout(250)
    return None

def toast(page, text, t=40):
    for _ in range(t * 4):
        if re.search(text, page.locator("body").inner_text(), re.I): return True
        page.wait_for_timeout(250)
    return False

def photos(page, sub=""):
    page.goto(f"https://mail.{D}/en/apps/photos{('/' + sub) if sub else ''}", wait_until="load")
    for _ in range(80):
        f = page_frame(page, "Photos", 2)
        if f and f.locator("[data-testid=view-title]").count(): return f
        page.wait_for_timeout(250)
    sys.exit("photos didn't load")

def select(f, ids):
    for i in ids:
        t = f.locator(f"[data-testid=photo-tile][data-id='{i}']"); t.hover(); t.locator("[data-testid=tile-check]").click()

def loaded(f, n=1):
    for _ in range(80):
        if f.locator("[data-testid=photo-tile][data-loaded='1']").count() >= n: return
        f.page.wait_for_timeout(250)

def main():
    with sync_playwright() as p:
        b = p.chromium.launch(); page = b.new_page(viewport={"width": 1400, "height": 950})
        sign_in(page); page.wait_for_timeout(1500)
        # An album to share.
        f = photos(page); loaded(f, 2)
        first = [t.get_attribute("data-id") for t in f.locator("[data-testid=photo-tile]").all()[:2]]
        before = first[0]
        select(f, first[:1]); f.locator("[data-testid=sel-album]").click()
        album = f"Mail album {int(time.time())}"
        dlg = f.locator("[data-testid=album-picker]"); dlg.locator("input").fill(album); dlg.get_by_role("button", name="Create").click()
        toast(page, "created")

        page.goto(f"https://mail.{D}/en/mail/inbox", wait_until="load"); page.wait_for_timeout(3000)
        page.get_by_role("button", name=re.compile("^Compose")).first.click(); page.wait_for_timeout(2500)
        page.get_by_role("button", name=re.compile("^Attach")).last.click(); page.wait_for_timeout(800)
        page.get_by_text("From Photos").first.click()
        f = frame_with(page, "Smaller pictures")
        if not f: shot(page, "x-attach"); sys.exit("attach dialog missing")
        loaded(f, 2)
        # Two pictures: a video is attached as it is, so saving it back adds no copy.
        pictures = [t for t in f.locator("[data-testid=photo-tile]").all() if "\u25b6" not in t.inner_text()]
        for t in pictures[:2]: t.locator("button").first.click()
        shot(page, "1-picked")
        f.locator("[data-testid=attach-go]").click()
        ok["attach toast"] = toast(page, "2 attached")
        page.wait_for_timeout(1500); shot(page, "2-attached")
        ok["attachments in composer"] = page.locator("text=/\\.jpg/").count() >= 2

        # Options > Share a Photos album.
        page.get_by_role("button", name=re.compile("^Options|More options", re.I)).last.click(); page.wait_for_timeout(800)
        page.get_by_text("Share a Photos album").first.click()
        f = frame_with(page, "A link to the album")
        if not f: shot(page, "x-album"); sys.exit("album dialog missing")
        f.locator("[data-testid=album-choice]", has_text=album).first.click()
        ok["album link inserted"] = toast(page, "Link inserted")
        page.wait_for_timeout(1000)
        body = page.locator("[contenteditable=true]").last.inner_html()
        ok["link in body"] = f"photos.{D}/share/" in body and album in body
        shot(page, "3-body")

        page.get_by_placeholder("Recipient email addresses").fill(f"{USER}@konbi.test"); page.keyboard.press("Enter")
        page.get_by_placeholder("Subject", exact=True).fill(SUBJECT)
        page.get_by_role("button", name=re.compile("^Send$", re.I)).first.click(); page.wait_for_timeout(6000)

        # Save one attachment, then all pictures of the message.
        page.goto(f"https://mail.{D}/en/mail/inbox", wait_until="load"); page.wait_for_timeout(5000)
        page.get_by_text(SUBJECT).first.click(); page.wait_for_timeout(5000)
        page.get_by_test_id("attachment").last.hover()   # 1.22: a tile's other actions show on hover
        page.get_by_role("button", name="More actions", exact=True).last.click(); page.wait_for_timeout(800)
        page.get_by_text("Save to Photos").first.click()
        ok["save attachment"] = toast(page, r"1 uploaded|already there")
        shot(page, "4-saved")
        btn = page.locator('[data-plugin-action-key="photos:save-pictures"]:visible')
        if btn.count(): btn.first.click()
        else:
            page.locator("[data-overflow-item]").first.locator("xpath=ancestor::*[.//button[@aria-haspopup]][1]//button[@aria-haspopup]").last.click()
            page.wait_for_timeout(800); page.get_by_text("Save pictures to Photos").last.click()
        ok["save pictures"] = toast(page, r"already there")
        shot(page, "5-saved-all")

        # Clean up: the saved copies are the newest items; the album.
        f = photos(page); loaded(f, 3)
        tiles = [t.get_attribute("data-id") for t in f.locator("[data-testid=photo-tile]").all()]
        new = tiles[:tiles.index(before)] if before in tiles else []
        print("saved copies:", len(new))
        ok["copies in timeline"] = len(new) == 2
        if new:
            select(f, new); f.locator("[data-testid=sel-delete]").click(); toast(page, "trash")
            f = photos(page, "trash"); loaded(f)
            select(f, new); f.get_by_role("button", name="Delete for good").first.click()
            f.locator("[data-testid=photos-confirm]").get_by_role("button", name="Delete for good").click(); toast(page, "for good")
        f = photos(page, "albums"); f.get_by_text(album).click(); page.wait_for_timeout(1500)
        f.get_by_role("button", name="Delete album").click(); f.locator("[data-testid=photos-confirm]").get_by_role("button", name="Delete album").click()
        page.wait_for_timeout(1000)
        print(ok)
        print("photos mail ok:", all(ok.values()))
        sys.exit(0 if all(ok.values()) else 1)

if __name__ == "__main__":
    main()
