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
# Deep and long, to check the menu never scrolls sideways.
DEEP = PATH + [f"a rather long folder name at level {n} for the menu" for n in range(4, 9)]
AUTH = {"Authorization": "Basic " + base64.b64encode(f"{USER}:{PW}".encode()).decode()}

def dav(path, method):
    r = urllib.request.Request(f"https://dav.{D}/" + urllib.parse.quote(path) + "/", method=method, headers=AUTH)
    try: return urllib.request.urlopen(r).status
    except urllib.error.HTTPError as e: return e.code

def main():
    for i in range(1, len(DEEP) + 1): dav("/".join(DEEP[:i]), "MKCOL")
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
        # Open the deep, long-named branch, then measure: nothing in the menu wider than it.
        page.goto(f"https://mail.{D}/en/apps/sftpgo/files/" + "/".join(urllib.parse.quote(x) for x in DEEP), wait_until="load")
        f = page_frame(page, "My files"); page.wait_for_timeout(5000)
        wide = f.evaluate("""() => {
          const nav = document.querySelector('nav');
          const boxes = [nav, ...nav.querySelectorAll('*')].filter((e) => getComputedStyle(e).overflowX !== 'visible' || e === nav);
          const over = boxes.filter((e) => e.scrollWidth > e.clientWidth + 1);
          // A name cut with an ellipsis is wider than its box by design; only boxes that can scroll count.
          const scrolls = over.filter((e) => ['auto', 'scroll'].includes(getComputedStyle(e).overflowX) || e === nav);
          return { navW: nav.clientWidth, overflow: scrolls.length, ellipsis: over.filter((e) => getComputedStyle(e).textOverflow === 'ellipsis').length,
                   kinds: over.map((e) => e.tagName + ':' + getComputedStyle(e).overflowX + ':' + getComputedStyle(e).textOverflow).slice(0, 6),
                   outside: [...nav.querySelectorAll('[role=treeitem]')].filter((e) => e.getBoundingClientRect().right > nav.getBoundingClientRect().right + 1).length,
                   deepShown: !!nav.querySelector('[aria-selected=true][data-path$="level 8 for the menu"]') };
        }""")
        no_scroll = wide["overflow"] == 0 and wide["outside"] == 0 and wide["deepShown"]
        print("no sideways scroll:", no_scroll, wide)
        page.screenshot(path="/out/tree.png") if len(sys.argv) > 1 else None
        b.close()
    for i in range(len(DEEP), 0, -1): dav("/".join(DEEP[:i]), "DELETE")
    ok = reached and unfolded and no_scroll
    print("tree ok:", ok)
    sys.exit(0 if ok else 1)

if __name__ == "__main__":
    main()
