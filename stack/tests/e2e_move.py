"""Drag and drop to move in the Drive app (bulwark-sftpgo SPEC F11).

A file dragged from the list onto a folder in the menu's tree moves there; a
file dragged onto a folder row in the list moves there too. With the mouse: a folder in
the menu dragged onto another one moves there, so does a folder row dragged onto the
menu. A shared folder ("konbi", F18) goes into one of alice's folders, moves along with
that folder, stops it being deleted, and goes back to the top.
E2E_BROWSER=firefox runs it in Firefox.
"""
import base64, os, sys, time, urllib.parse, urllib.request
from playwright.sync_api import sync_playwright
sys.path.insert(0, "/tests")
from e2e_plugin import sign_in, D, USER, PW
from e2e_page import page_frame

TOP = f"move check {int(time.time())}"
AUTH = {"Authorization": "Basic " + base64.b64encode(f"{USER}:{PW}".encode()).decode()}

def dav(path, method, data=None):
    r = urllib.request.Request(f"https://dav.{D}/" + urllib.parse.quote(path), method=method, headers=AUTH, data=data)
    try: return urllib.request.urlopen(r).status
    except urllib.error.HTTPError as e: return e.code

def folder(path):
    return dav(path + "/", "PROPFIND") == 207

def until(fn, page, t=15):
    for _ in range(t * 4):
        if fn(): return True
        page.wait_for_timeout(250)
    return False

def drag(f, src, dst):
    # HTML5 drag and drop with a shared DataTransfer, as a browser does it.
    f.evaluate("""([s, d]) => {
      const dt = new DataTransfer();
      const a = document.querySelector(s), b = document.querySelector(d);
      a.dispatchEvent(new DragEvent('dragstart', { bubbles: true, dataTransfer: dt }));
      b.dispatchEvent(new DragEvent('dragover', { bubbles: true, cancelable: true, dataTransfer: dt }));
      b.dispatchEvent(new DragEvent('drop', { bubbles: true, cancelable: true, dataTransfer: dt }));
      a.dispatchEvent(new DragEvent('dragend', { bubbles: true, dataTransfer: dt }));
    }""", [src, dst])

def main():
    shared = {}
    for p in (TOP, f"{TOP}/A", f"{TOP}/B", f"{TOP}/C", f"{TOP}/C/inner", f"{TOP}/D"): dav(p + "/", "MKCOL")
    dav(f"{TOP}/one.txt", "PUT", b"1"); dav(f"{TOP}/two.txt", "PUT", b"2")
    with sync_playwright() as p:
        b = getattr(p, os.environ.get("E2E_BROWSER", "chromium")).launch()
        # Tall: the last drag goes to the top of the folder tree from a folder far down it, and
        # a drag doesn't get there when the tree has to scroll (many shared folders).
        page = b.new_page(viewport={"width": 1400, "height": 3200})
        sign_in(page); page.wait_for_timeout(2000)
        page.goto(f"https://mail.{D}/en/apps/drive/files/" + urllib.parse.quote(TOP), wait_until="load")
        f = page_frame(page, "My files"); page.wait_for_timeout(3000)
        f.get_by_role("tree").get_by_role("button", name=f"Open {TOP}").click(); page.wait_for_timeout(1500)
        drag(f, f'[data-drag-path="/{TOP}/one.txt"]', f'[role=treeitem][data-path="/{TOP}/A"]')
        page.wait_for_timeout(2500)
        drag(f, f'[data-drag-path="/{TOP}/two.txt"]', f'[data-drag-path="/{TOP}/B"]')
        page.wait_for_timeout(2500)
        gone = f.locator(f'[data-drag-path="/{TOP}/one.txt"], [data-drag-path="/{TOP}/two.txt"]').count() == 0
        # ── with the mouse
        row = lambda path: f.locator(f'[role=treeitem][data-path="{path}"]')
        row(f"/{TOP}/C").drag_to(row(f"/{TOP}/A"))                                   # menu onto menu
        menu_folder = until(lambda: folder(f"{TOP}/A/C/inner") and not folder(f"{TOP}/C"), page)
        page.wait_for_timeout(2000)
        f.locator(f'[data-drag-path="/{TOP}/D"]').drag_to(row(f"/{TOP}/B"))          # list onto menu
        list_folder = until(lambda: folder(f"{TOP}/B/D") and not folder(f"{TOP}/D"), page)
        page.wait_for_timeout(2000)
        # ── a shared folder
        def opened(path):
            page.goto(f"https://mail.{D}/en/apps/drive/files/" + urllib.parse.quote(path), wait_until="load")
            g = page_frame(page, "My files"); page.wait_for_timeout(3000); return g
        def shared_at(path): return until(lambda: folder(path), page, 30)
        try:
            f.get_by_role("tree").locator('[role=treeitem][data-path="/konbi"]').drag_to(row(f"/{TOP}/A"))
            shared["into my folder"] = shared_at(f"{TOP}/A/konbi") and not folder("konbi")
            f = opened(f"{TOP}/A/konbi")
            page.screenshot(path="/out/move-shared.png")
            row(f"/{TOP}/A").drag_to(row(f"/{TOP}/B"))                                # the folder around it
            shared["goes along"] = shared_at(f"{TOP}/B/A/konbi") and not folder(f"{TOP}/A")
            f = opened(f"{TOP}/B/A")
            f.get_by_role("button", name="Delete folder").click(); page.wait_for_timeout(800)
            page.get_by_role("button", name="Delete", exact=True).last.click()
            shared["delete explained"] = until(lambda: "holds the shared folder" in page.locator("body").inner_text(), page) and folder(f"{TOP}/B/A/konbi")
            f = opened(f"{TOP}/B/A/konbi")
            row(f"/{TOP}/B/A/konbi").drag_to(row("/"))                                # back to the top
            shared["back to the top"] = shared_at("konbi") and not folder(f"{TOP}/B/A/konbi")
        finally:
            if not folder("konbi"): print("LEFT: alice's konbi folder is not at the top of Drive")
        b.close()
    in_tree = dav(f"{TOP}/B/A/one.txt", "HEAD") == 200      # A ends up in B (the shared folder part)
    in_list = dav(f"{TOP}/B/two.txt", "HEAD") == 200
    print("onto the tree:", in_tree, "onto a folder row:", in_list, "list updated:", gone)
    print("menu folder moved:", menu_folder, "list folder onto menu:", list_folder, "shared folder:", shared)
    dav(f"{TOP}/", "DELETE")
    ok = in_tree and in_list and gone and menu_folder and list_folder and len(shared) == 4 and all(shared.values())
    print("move ok:", ok); sys.exit(0 if ok else 1)

if __name__ == "__main__":
    main()
