"""Browser check of the bulwark-sftpgo Files page (F6), run after e2e_plugin.py
connected alice: open /apps/sftpgo/files, make a folder, upload into it,
check the clean URLs, reload, Back, rename and delete."""
import os, re, sys, time, base64, urllib.request, urllib.parse
from playwright.sync_api import sync_playwright
sys.path.insert(0, os.path.dirname(__file__))
from e2e_plugin import sign_in, D, USER, PW
from e2e_m2 import button

FOLDER = f"page check {int(time.time())}"

def dav(path, method="GET"):
    r = urllib.request.Request(f"https://dav.{D}{path}", method=method,
        headers={"Authorization": "Basic " + base64.b64encode(f"{USER}:{PW}".encode()).decode()})
    try: return urllib.request.urlopen(r).status
    except urllib.error.HTTPError as e: return e.code

def page_frame(page, needle, t=20):
    for _ in range(t * 2):
        for f in page.frames:
            if "frame=slot" not in f.url: continue
            try:
                if needle in f.inner_text("body", timeout=500): return f
            except Exception: pass
        page.wait_for_timeout(500)
    return None

def shot(page, n): page.screenshot(path=f"/out/page-{n}.png")

def main():
    with sync_playwright() as p:
        b = p.chromium.launch(); page = b.new_page(viewport={"width": 1400, "height": 900})
        sign_in(page); page.wait_for_timeout(2000)
        rail = page.get_by_role("link", name="Drive").or_(page.get_by_role("button", name="Drive"))
        print("rail entry:", rail.count() > 0)
        page.goto(f"https://mail.{D}/en/apps/sftpgo/files", wait_until="load")
        f = page_frame(page, "hello.txt"); shot(page, "1-home")
        if not f: sys.exit("page missing")
        # new folder -> URL follows
        f.get_by_role("button", name="New", exact=True).first.click(); f.get_by_role("menuitem", name="Folder").click(); page.wait_for_timeout(800)
        page.get_by_role("dialog").locator("input").first.fill(FOLDER); page.keyboard.press("Enter")
        page.wait_for_url(re.compile(r"/apps/sftpgo/files/page%20check"), timeout=15000)
        print("folder url:", urllib.parse.unquote(page.url.split("/apps/")[1]))
        f = page_frame(page, "My files"); page.wait_for_timeout(1000); shot(page, "2-folder")
        # upload
        # Upload opens a dialog; drop a file on its zone (Bulwark's overlay steps aside for dialogs)
        f.get_by_role("button", name="Upload", exact=True).last.click()
        d = page_frame(page, "Choose files")
        d.evaluate("""() => {
          const dt = new DataTransfer(); dt.items.add(new File(['from the page'], 'note.txt', { type: 'text/plain' }));
          const z = document.querySelector('[data-testid=sftpgo-drop-zone]');
          for (const type of ['dragenter', 'dragover', 'drop']) z.dispatchEvent(new DragEvent(type, { bubbles: true, cancelable: true, dataTransfer: dt }));
        }""")
        page_frame(page, "Uploaded to"); shot(page, "3-uploaded")
        button(page, d, "Close").click()
        page.wait_for_timeout(1500); shot(page, "3b-closed"); f = page_frame(page, "note.txt")
        up = dav("/" + urllib.parse.quote(FOLDER) + "/note.txt")
        print("uploaded over the page:", up)
        # select -> file URL; reload keeps it
        f.get_by_text("note.txt", exact=True).last.click()
        page.wait_for_url(re.compile(r"note\.txt$"), timeout=10000)
        page.reload(wait_until="load"); f = page_frame(page, "note.txt"); page.wait_for_timeout(1000); f = f if f and f.get_by_role("button", name="File actions").count() == 1 else None; shot(page, "4-selected")
        print("reload keeps the selection:", f is not None)
        # rename
        f.get_by_role("button", name="File actions").click(); f.get_by_role("menuitem", name="Rename").click(); page.wait_for_timeout(800)
        inp = page.get_by_role("dialog").locator("input").first; inp.fill("renamed.txt"); page.keyboard.press("Enter")
        page.wait_for_url(re.compile(r"renamed\.txt$"), timeout=10000)
        renamed = dav("/" + urllib.parse.quote(FOLDER) + "/renamed.txt")
        print("renamed:", renamed)
        # back goes to the previous place
        page.go_back(); page.wait_for_timeout(2000)
        print("back:", urllib.parse.unquote(page.url.split("/apps/")[1]))
        # delete the folder from its own page
        page.goto(f"https://mail.{D}/en/apps/sftpgo/files/{urllib.parse.quote(FOLDER)}", wait_until="load")
        f = page_frame(page, "renamed.txt")
        f.get_by_role("button", name="Delete folder").click(); page.wait_for_timeout(800)
        page.get_by_role("dialog").get_by_role("button", name="Delete").click()
        page.wait_for_url(re.compile(r"/apps/sftpgo/files/?$"), timeout=10000); page.wait_for_timeout(1500)
        gone = dav("/" + urllib.parse.quote(FOLDER) + "/")
        print("folder deleted:", gone)
        shot(page, "5-done")
        # F8: command palette
        # Focus Bulwark itself: shortcuts typed inside a plugin frame stay in the frame.
        page.evaluate("() => { document.activeElement?.blur(); document.body.focus(); }")
        page.keyboard.press("Control+k"); page.wait_for_timeout(800); page.keyboard.type("Drive"); page.wait_for_timeout(800)
        entries = page.get_by_text(re.compile("^Drive: ")).all_inner_texts()
        page.get_by_text("Drive: Shares").first.click(); page.wait_for_timeout(2500)
        palette = "Drive: Open files" in entries and page.url.endswith("/apps/sftpgo/files/~shares")
        print("palette:", entries, palette)
        # left menu: Home, then back to the link lists
        m = page_frame(page, "My files")
        m.get_by_role("button", name="Upload links").click(); page.wait_for_timeout(2000)
        menu_ok = page.url.endswith("/apps/sftpgo/files/~uploads")
        m = page_frame(page, "My files")
        m.get_by_role("button", name="Home").click(); page.wait_for_timeout(2000)
        menu_ok = menu_ok and re.search(r"/apps/sftpgo/files/?$", page.url) is not None
        print("left menu:", menu_ok)
        # phone width: the page still shows the files
        page.set_viewport_size({"width": 400, "height": 820})
        page.goto(f"https://mail.{D}/en/apps/sftpgo/files", wait_until="load")
        phone = page_frame(page, "hello.txt") is not None; shot(page, "6-phone")
        print("phone:", phone)
        ok = palette and menu_ok and phone and up == 200 and renamed == 200 and gone == 404 and f is not None
        print("page ok:", ok)
        b.close(); sys.exit(0 if ok else 1)

if __name__ == "__main__":
    main()
