"""Photos (bulwark-immich) as a user: menu, select, favorite, album, shared link, archive,
trash and restore, upload, search, viewer info. Cleans up what it makes.
Usage: E2E_USER=alice python e2e_photos_app.py [shots]"""
import base64, re, sys, time, zlib, struct
from playwright.sync_api import sync_playwright
sys.path.insert(0, "/tests")
from e2e_plugin import sign_in, D
from e2e_page import page_frame

SHOTS = len(sys.argv) > 1
ok = {}

def png(r, g, b, w=64, hgt=48):
    raw = b"".join(b"\x00" + bytes([r, g, b]) * w for _ in range(hgt))
    def chunk(t, d): return struct.pack(">I", len(d)) + t + d + struct.pack(">I", zlib.crc32(t + d) & 0xffffffff)
    return b"\x89PNG\r\n\x1a\n" + chunk(b"IHDR", struct.pack(">IIBBBBB", w, hgt, 8, 2, 0, 0, 0)) + chunk(b"IDAT", zlib.compress(raw)) + chunk(b"IEND", b"")

def main():
    with sync_playwright() as p:
        b = p.chromium.launch(); page = b.new_page(viewport={"width": 1400, "height": 900})
        sign_in(page); page.wait_for_timeout(1500)
        def goto(sub=""):
            page.goto(f"https://mail.{D}/en/apps/photos{('/' + sub) if sub else ''}", wait_until="load")
            for _ in range(80):
                f = page_frame(page, "Photos", 2)
                if f and f.locator("[data-testid=view-title]").count(): return f
                page.wait_for_timeout(250)
            sys.exit(f"photos view {sub!r} didn't load")
        def count(f):
            for _ in range(60):
                m = re.search(r"(\d+) items?", f.locator("main").inner_text())
                if m: return int(m.group(1))
                if re.search(r"\b1 item\b", f.locator("main").inner_text()): return 1
                page.wait_for_timeout(250)
            return -1
        def tiles(f, n=1):
            for _ in range(80):
                if f.locator("[data-testid=photo-tile][data-loaded='1']").count() >= n: return
                page.wait_for_timeout(250)
        def toast(text):
            for _ in range(40):
                if re.search(text, page.locator("body").inner_text(), re.I): return True
                page.wait_for_timeout(250)
            return False
        rail = [a.get_attribute("href") for a in page.locator("a[href*='/apps/']").all()]
        ok["drive before photos"] = rail.index("/apps/drive/files") < rail.index("/apps/photos") if "/apps/photos" in rail else False
        if "/apps/tasks" in rail:   # Tasks is an optional part (README)
            ok["tasks before drive"] = rail.index("/apps/tasks") < rail.index("/apps/drive/files")

        f = goto()
        nav = f.locator("[data-testid=photos-nav]").inner_text()
        ok["menu"] = all(w in nav for w in ("Photos", "Albums", "Places", "Favorites", "Archive", "Shared links", "Trash"))
        total = count(f); tiles(f, 3)
        print("timeline items:", total)
        if SHOTS: page.screenshot(path="/out/app-1-timeline.png")

        # Select two, favorite them.
        ids = []
        for i in (0, 1):
            t = f.locator("[data-testid=photo-tile]").nth(i); t.hover(); t.locator("[data-testid=tile-check]").click()
            ids.append(t.get_attribute("data-id"))
        ok["selection bar"] = "2 selected" in f.locator("[data-testid=selection-bar]").inner_text()
        if SHOTS: page.screenshot(path="/out/app-2-selected.png")
        f.locator("[data-testid=sel-favorite]").click(); ok["favorite"] = toast("added to favorites")
        f = goto("favorites"); tiles(f)
        favs = [t.get_attribute("data-id") for t in f.locator("[data-testid=photo-tile]").all()]
        ok["favorites view"] = all(i in favs for i in ids)
        # Unfavorite them again.
        for i in ids:
            t = f.locator(f"[data-testid=photo-tile][data-id='{i}']"); t.hover(); t.locator("[data-testid=tile-check]").click()
        f.locator("[data-testid=sel-favorite]").click(); toast("removed from favorites")

        # Add both to a new album through the picker.
        f = goto(); tiles(f, 2)
        for i in ids:
            t = f.locator(f"[data-testid=photo-tile][data-id='{i}']"); t.hover(); t.locator("[data-testid=tile-check]").click()
        f.locator("[data-testid=sel-album]").click()
        dlg = f.locator("[data-testid=album-picker]"); name = f"e2e album {int(time.time())}"
        dlg.locator("input").fill(name); dlg.get_by_role("button", name="Create").click()
        ok["album created"] = toast(f"Album {name} created")
        f = goto("albums")
        for _ in range(40):
            if f.get_by_text(name).count(): break
            page.wait_for_timeout(250)
        f.get_by_text(name).click()
        for _ in range(40):
            if f.locator("[data-testid=view-title]").inner_text() == name: break
            page.wait_for_timeout(250)
        ok["album view"] = count(f) == 2
        if SHOTS: page.screenshot(path="/out/app-3-album.png")

        # Public link to the album.
        f.get_by_role("button", name="Public link").click()
        ld = f.locator("[data-testid=link-dialog]"); ld.locator("[data-testid=link-create]").click()
        for _ in range(40):
            if ld.locator("[data-testid=link-url]").count(): break
            page.wait_for_timeout(250)
        url = ld.locator("[data-testid=link-url]").input_value()
        ok["link made"] = url.startswith(f"https://photos.{D}/share/")
        ld.get_by_role("button", name="Close").click()
        # The link opens signed out.
        ctx2 = b.new_context(); p2 = ctx2.new_page(); p2.goto(url, wait_until="networkidle")
        ok["link opens signed out"] = name in p2.locator("body").inner_text(); ctx2.close()
        # Links view shows it; revoke.
        f = goto("links")
        for _ in range(40):
            if f.locator("[data-testid=link-row]").count(): break
            page.wait_for_timeout(250)
        row = f.locator("[data-testid=link-row]", has_text=name).first
        ok["links view"] = row.count() == 1
        row.locator("[data-testid=link-revoke]").click(); f.locator("[data-testid=photos-confirm]").get_by_role("button", name="Revoke").click()
        ok["link revoked"] = toast("Link revoked")
        # Delete the album.
        f = goto("albums"); f.get_by_text(name).click(); page.wait_for_timeout(1000)
        f.get_by_role("button", name="Delete album").click(); f.locator("[data-testid=photos-confirm]").get_by_role("button", name="Delete album").click()
        page.wait_for_timeout(1500)

        # Archive one: it leaves the timeline; unarchive.
        f = goto(); tiles(f); before = count(f)
        t = f.locator(f"[data-testid=photo-tile][data-id='{ids[0]}']"); t.hover(); t.locator("[data-testid=tile-check]").click()
        f.locator("[data-testid=sel-archive]").click(); toast("archived")
        f = goto(); after = count(f)
        f = goto("archive"); tiles(f)
        ok["archive"] = after == before - 1 and f.locator(f"[data-testid=photo-tile][data-id='{ids[0]}']").count() == 1
        t = f.locator(f"[data-testid=photo-tile][data-id='{ids[0]}']"); t.hover(); t.locator("[data-testid=tile-check]").click()
        f.locator("[data-testid=sel-archive]").click(); toast("back in the timeline")

        # Upload a picture, delete it to the trash, restore it, delete it for good.
        f = goto(); before = count(f)
        f.locator("[data-testid=photos-upload-input]").set_input_files(files=[{"name": f"e2e-{int(time.time())}.png", "mimeType": "image/png", "buffer": png(200, 40, 90)}])
        ok["upload"] = toast("1 uploaded")
        f = goto(); ok["upload in timeline"] = count(f) == before + 1; tiles(f)
        newest = f.locator("[data-testid=photo-tile]").first.get_attribute("data-id")
        f.locator("[data-testid=photo-tile]").first.locator("button").first.click()
        v = f.locator("[data-testid=photo-viewer]")
        for _ in range(40):
            if v.locator("[data-testid=photo-full]").count(): break
            page.wait_for_timeout(250)
        v.locator("[data-testid=viewer-info]").click()
        ok["viewer info"] = "File" in v.locator("[data-testid=viewer-panel]").inner_text()
        if SHOTS: page.screenshot(path="/out/app-4-viewer.png")
        v.locator("[data-testid=viewer-delete]").click(); toast("Moved to the trash")
        f = goto("trash"); tiles(f)
        ok["trash"] = f.locator(f"[data-testid=photo-tile][data-id='{newest}']").count() == 1
        t = f.locator(f"[data-testid=photo-tile][data-id='{newest}']"); t.hover(); t.locator("[data-testid=tile-check]").click()
        f.get_by_role("button", name="Restore").click(); ok["restore"] = toast("Restored")
        f = goto(); tiles(f)
        t = f.locator(f"[data-testid=photo-tile][data-id='{newest}']"); t.hover(); t.locator("[data-testid=tile-check]").click()
        f.locator("[data-testid=sel-delete]").click(); toast("Moved to the trash")
        f = goto("trash"); tiles(f)
        t = f.locator(f"[data-testid=photo-tile][data-id='{newest}']"); t.hover(); t.locator("[data-testid=tile-check]").click()
        f.get_by_role("button", name="Delete for good").first.click()
        f.locator("[data-testid=photos-confirm]").get_by_role("button", name="Delete for good").click()
        ok["delete for good"] = toast("deleted for good")

        # Search (smart search runs on Immich's machine learning).
        f = goto(); s = f.locator("[data-testid=photos-search-form] input"); s.fill("red"); s.press("Enter")
        for _ in range(80):
            txt = f.locator("main").inner_text()
            if "Search: red" in txt and (f.locator("[data-testid=photo-tile]").count() or "Nothing found" in txt): break
            page.wait_for_timeout(250)
        n = f.locator("[data-testid=photo-tile]").count()
        print("search 'red':", n, "results")
        ok["search"] = n > 0
        faces = "People" in nav     # face recognition is optional (README, "Optional parts")
        for name_ in (("People", "Places") if faces else ("Places",)):
            f.locator("[data-testid=photos-nav]").get_by_role("button", name=name_).click(); page.wait_for_timeout(2500)
            print(name_.lower() + ":", f.locator("main").inner_text()[:100].replace("\n", " | "))
        print(ok)
        print("photos app ok:", all(ok.values()))
        sys.exit(0 if all(ok.values()) else 1)

if __name__ == "__main__":
    main()
