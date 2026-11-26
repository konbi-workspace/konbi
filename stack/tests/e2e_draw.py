"""Whiteboards in Drive, edited with konbi draw (Excalidraw, draw.$BASE_DOMAIN).

New whiteboard -> the editor opens at ~edit/<name>.excalidraw and creates the file;
draw a rectangle, Save: the file in SFTPGo holds it; Save as PNG puts a picture next
to it; reload -> still "Saved", with the rectangle.
"""
import base64, json, re, sys, time, urllib.parse, urllib.request
from playwright.sync_api import sync_playwright
sys.path.insert(0, "/tests")
from e2e_plugin import sign_in, D, USER, PW
from e2e_page import page_frame, dav

NAME = f"draw check {int(time.time())}"

def fetch(path):
    r = urllib.request.Request(f"https://dav.{D}{path}", headers={"Authorization": "Basic " + base64.b64encode(f"{USER}:{PW}".encode()).decode()})
    try: return urllib.request.urlopen(r).read()
    except urllib.error.HTTPError: return None

def editor(page, t=30):
    for _ in range(t * 2):
        for f in page.frames:
            if f.url.startswith(f"https://draw.{D}/"): return f
        page.wait_for_timeout(500)
    return None

def rects(raw):
    try: return [e for e in json.loads(raw)["elements"] if e["type"] == "rectangle" and not e.get("isDeleted")]
    except Exception: return []

def main():
    path = "/" + urllib.parse.quote(NAME + ".excalidraw"); png = "/" + urllib.parse.quote(NAME + ".png")
    with sync_playwright() as p:
        b = p.chromium.launch(); page = b.new_page(viewport={"width": 1400, "height": 900})
        page.on("console", lambda m: print("CONSOLE", m.type, m.text[:200]) if m.type in ("error", "warning") and "draw." in (m.location or {}).get("url", "draw.") else None)
        sign_in(page); page.wait_for_timeout(2000)
        page.goto(f"https://mail.{D}/en/apps/sftpgo/files", wait_until="load")
        f = page_frame(page, "My files"); page.wait_for_timeout(1000)
        f.get_by_role("button", name="New", exact=True).first.click(); page.wait_for_timeout(300); page.screenshot(path="/out/new-menu.png") if len(sys.argv) > 1 else None; f.get_by_role("menuitem", name="Whiteboard").click(); page.wait_for_timeout(800)
        page.get_by_role("dialog").locator("input").first.fill(NAME); page.keyboard.press("Enter")
        page.wait_for_url(re.compile(r"/~edit/draw%20check%20\d+\.excalidraw$"), timeout=15000)
        e = editor(page); e.wait_for_selector("canvas.interactive", timeout=20000); page.wait_for_timeout(2000)
        created = fetch(path) is not None
        box = e.locator("canvas.interactive").bounding_box()
        e.locator("[data-testid=toolbar-rectangle]").click(force=True)
        x, y = box["x"] + box["width"] / 2, box["y"] + box["height"] / 2
        page.mouse.move(x - 120, y - 80); page.mouse.down(); page.mouse.move(x + 120, y + 80, steps=8); page.mouse.up()
        page.wait_for_timeout(800)
        if len(sys.argv) > 1: page.screenshot(path="/out/draw-1.png")
        f = page_frame(page, "Unsaved changes", 10)
        f.get_by_role("button", name="Save", exact=True).click()
        page_frame(page, "Saved", 15)
        saved = len(rects(fetch(path) or b"")) == 1
        page_frame(page, "Saved", 5).get_by_role("button", name="Save as PNG").click(); page.wait_for_timeout(3000)
        picture = (fetch(png) or b"")[:8] == b"\x89PNG\r\n\x1a\n"
        page.screenshot(path="/out/draw.png") if len(sys.argv) > 1 else None
        page.reload(wait_until="load"); page.wait_for_timeout(4000)
        reopened = editor(page) is not None and page_frame(page, "Saved", 15) is not None
        print("created:", created, "saved:", saved, "png:", picture, "reopened:", reopened)
        dav(path, "DELETE"); dav(png, "DELETE")
        b.close()
    ok = created and saved and picture and reopened
    print("draw ok:", ok); sys.exit(0 if ok else 1)

if __name__ == "__main__":
    main()
