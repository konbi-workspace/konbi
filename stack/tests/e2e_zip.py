"""Zip and unzip in Drive (bulwark-sftpgo SPEC F12).

Compress a folder with two files and a subfolder: a .zip appears next to it.
Extract that zip: a new folder holds the same files and content.
"""
import base64, sys, time, urllib.parse, urllib.request
from playwright.sync_api import sync_playwright
sys.path.insert(0, "/tests")
from e2e_plugin import sign_in, D, USER, PW
from e2e_page import page_frame

TOP = f"zip check {int(time.time())}"
AUTH = {"Authorization": "Basic " + base64.b64encode(f"{USER}:{PW}".encode()).decode()}

def dav(path, method, data=None):
    r = urllib.request.Request(f"https://dav.{D}/" + urllib.parse.quote(path), method=method, headers=AUTH, data=data)
    try:
        with urllib.request.urlopen(r) as res: return res.status, res.read()
    except urllib.error.HTTPError as e: return e.code, b""

def main():
    for p in (TOP, f"{TOP}/Box", f"{TOP}/Box/inner"): dav(p + "/", "MKCOL")
    dav(f"{TOP}/Box/one.txt", "PUT", b"first"); dav(f"{TOP}/Box/inner/two.txt", "PUT", b"second")
    with sync_playwright() as p:
        b = p.chromium.launch(); page = b.new_page(viewport={"width": 1400, "height": 900})
        sign_in(page); page.wait_for_timeout(2000)
        page.goto(f"https://mail.{D}/en/apps/sftpgo/files/" + urllib.parse.quote(f"{TOP}/Box"), wait_until="load")
        f = page_frame(page, "My files"); page.wait_for_timeout(3000)
        f.get_by_role("button", name="Folder actions").click(); page.wait_for_timeout(300); page.screenshot(path="/out/folder-menu.png") if len(sys.argv) > 1 else None; f.get_by_role("menuitem", name="Compress folder to zip").click()
        page.wait_for_timeout(5000)
        zipped = dav(f"{TOP}/Box.zip", "HEAD")[0] == 200
        print("compressed:", zipped)
        # The page now shows the zip selected next to the folder.
        f = page_frame(page, "My files")
        f.get_by_role("button", name="Extract").click()
        page.wait_for_timeout(6000)
        page.screenshot(path="/out/zip.png") if len(sys.argv) > 1 else None
        b.close()
    one = dav(f"{TOP}/Box (2)/one.txt", "GET"); two = dav(f"{TOP}/Box (2)/inner/two.txt", "GET")
    # Shared leading folders are dropped, so the content sits right in "Box (2)".
    extracted = one == (200, b"first") and two == (200, b"second")
    print("extracted:", extracted, one[0], two[0])
    for x in ("Box (2)/Box/inner/two.txt", "Box (2)/Box/one.txt", "Box (2)/Box/inner/", "Box (2)/Box/", "Box (2)/inner/two.txt", "Box (2)/one.txt", "Box (2)/inner/", "Box (2)/", "Box.zip", "Box/inner/two.txt", "Box/one.txt", "Box/inner/", "Box/", ""):
        dav(f"{TOP}/{x}", "DELETE")
    ok = zipped and extracted
    print("zip ok:", ok); sys.exit(0 if ok else 1)

if __name__ == "__main__":
    main()
