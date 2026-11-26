"""Drag and drop to move in the Drive app (bulwark-sftpgo SPEC F11).

A file dragged from the list onto a folder in the menu's tree moves there; a
file dragged onto a folder row in the list moves there too.
"""
import base64, sys, time, urllib.parse, urllib.request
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
    for p in (TOP, f"{TOP}/A", f"{TOP}/B"): dav(p + "/", "MKCOL")
    dav(f"{TOP}/one.txt", "PUT", b"1"); dav(f"{TOP}/two.txt", "PUT", b"2")
    with sync_playwright() as p:
        b = p.chromium.launch(); page = b.new_page(viewport={"width": 1400, "height": 900})
        sign_in(page); page.wait_for_timeout(2000)
        page.goto(f"https://mail.{D}/en/apps/sftpgo/files/" + urllib.parse.quote(TOP), wait_until="load")
        f = page_frame(page, "My files"); page.wait_for_timeout(3000)
        f.get_by_role("tree").get_by_role("button", name=f"Open {TOP}").click(); page.wait_for_timeout(1500)
        drag(f, f'[data-drag-path="/{TOP}/one.txt"]', f'[role=treeitem][data-path="/{TOP}/A"]')
        page.wait_for_timeout(2500)
        drag(f, f'[data-drag-path="/{TOP}/two.txt"]', f'[data-drag-path="/{TOP}/B"]')
        page.wait_for_timeout(2500)
        gone = f.locator(f'[data-drag-path="/{TOP}/one.txt"], [data-drag-path="/{TOP}/two.txt"]').count() == 0
        page.screenshot(path="/out/move.png") if len(sys.argv) > 1 else None
        b.close()
    in_tree = dav(f"{TOP}/A/one.txt", "HEAD") == 200
    in_list = dav(f"{TOP}/B/two.txt", "HEAD") == 200
    print("onto the tree:", in_tree, "onto a folder row:", in_list, "list updated:", gone)
    for x in ("A/one.txt", "B/two.txt", "one.txt", "two.txt", "A/", "B/", ""): dav(f"{TOP}/{x}", "DELETE")
    ok = in_tree and in_list and gone
    print("move ok:", ok); sys.exit(0 if ok else 1)

if __name__ == "__main__":
    main()
