"""The left menu's folder tree (bulwark-sftpgo SPEC F11).

From Home, open three levels with the chevrons and click the deepest folder: the URL
follows. Reload on that URL: the path to it is unfolded and the folder is highlighted.
"""
import base64, re, sys, time, urllib.parse, urllib.request
from playwright.sync_api import sync_playwright
sys.path.insert(0, "/tests")
from e2e_plugin import sign_in, D, USER, PW
from e2e_page import page_frame

TOP = f"tree check {int(time.time())}"
PATH = [TOP, "level two", "level three"]
AUTH = {"Authorization": "Basic " + base64.b64encode(f"{USER}:{PW}".encode()).decode()}

def dav(path, method):
    r = urllib.request.Request(f"https://dav.{D}/" + urllib.parse.quote(path) + "/", method=method, headers=AUTH)
    try: return urllib.request.urlopen(r).status
    except urllib.error.HTTPError as e: return e.code

def main():
    for i in range(1, len(PATH) + 1): dav("/".join(PATH[:i]), "MKCOL")
    with sync_playwright() as p:
        b = p.chromium.launch(); page = b.new_page(viewport={"width": 1400, "height": 900})
        sign_in(page); page.wait_for_timeout(2000)
        page.goto(f"https://mail.{D}/en/apps/sftpgo/files", wait_until="load")
        f = page_frame(page, "My files"); page.wait_for_timeout(1500)
        tree = f.get_by_role("tree")
        for name in PATH[:-1]:
            tree.get_by_role("button", name=f"Open {name}").click(); page.wait_for_timeout(1200)
        tree.locator(f'[role=treeitem][data-path="/{"/".join(PATH)}"] button').last.click()
        want = "/apps/sftpgo/files/" + "/".join(urllib.parse.quote(x) for x in PATH)
        page.wait_for_url(re.compile(re.escape(want) + "$"), timeout=10000)
        reached = page.url.endswith(want)
        print("reached from the menu:", reached)
        page.reload(wait_until="load"); f = page_frame(page, "My files"); page.wait_for_timeout(3000)
        item = f.locator(f'[role=treeitem][data-path="/{"/".join(PATH)}"]')
        unfolded = item.count() == 1 and item.get_attribute("aria-selected") == "true"
        opened = [f.locator(f'[role=treeitem][data-path="/{"/".join(PATH[:i])}"]').get_attribute("aria-expanded") for i in (1, 2)]
        unfolded = unfolded and opened == ["true", "true"]
        print("unfolded after reload:", unfolded, opened)
        page.screenshot(path="/out/tree.png") if len(sys.argv) > 1 else None
        b.close()
    for i in range(len(PATH), 0, -1): dav("/".join(PATH[:i]), "DELETE")
    ok = reached and unfolded
    print("tree ok:", ok)
    sys.exit(0 if ok else 1)

if __name__ == "__main__":
    main()
