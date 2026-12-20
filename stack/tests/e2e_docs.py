"""Word documents in the SFTPGo app, edited with EdenText (docs.$BASE_DOMAIN).

New document -> the editor opens at /apps/drive/files/~edit/<name>.docx and creates the
file; type, Save; the .docx in SFTPGo holds the text; reload -> the text is back.
"""
import base64, io, re, sys, time, zipfile, urllib.parse, urllib.request
from playwright.sync_api import sync_playwright
sys.path.insert(0, "/tests")
from e2e_plugin import sign_in, D, USER, PW
from e2e_page import page_frame, dav

NAME = f"docs check {int(time.time())}"
TEXT = "Hello from Bulwark and EdenText."

def fetch(path):
    r = urllib.request.Request(f"https://dav.{D}{path}", headers={"Authorization": "Basic " + base64.b64encode(f"{USER}:{PW}".encode()).decode()})
    return urllib.request.urlopen(r).read()

def editor(page, t=20):
    for _ in range(t * 2):
        for f in page.frames:
            if f.url.startswith(f"https://text.{D}/"):
                return f
        page.wait_for_timeout(500)
    return None

def main():
    with sync_playwright() as p:
        b = p.chromium.launch()
        page = b.new_page(viewport={"width": 1400, "height": 900})
        sign_in(page); page.wait_for_timeout(2000)
        page.goto(f"https://mail.{D}/en/apps/drive/files", wait_until="load")
        f = page_frame(page, "My files"); page.wait_for_timeout(1000)
        f.get_by_role("button", name="New", exact=True).first.click(); f.get_by_role("menuitem", name="Document", exact=True).click(); page.wait_for_timeout(800)
        page.get_by_role("dialog").locator("input").first.fill(NAME); page.keyboard.press("Enter")
        page.wait_for_url(re.compile(r"/~edit/docs%20check%20\d+\.docx$"), timeout=15000)
        path = "/" + urllib.parse.quote(NAME + ".docx")
        e = editor(page)
        e.locator(".ProseMirror").first.click(); page.keyboard.type(TEXT)
        f = page_frame(page, "Unsaved changes", 10)
        f.get_by_role("button", name="Save").click()
        page_frame(page, "Saved", 15)
        try: saved = TEXT.encode() in zipfile.ZipFile(io.BytesIO(fetch(path))).read("word/document.xml")
        except Exception: saved = False
        print("saved to SFTPGo:", saved)
        page.reload(wait_until="load"); page.wait_for_timeout(3000)
        e = editor(page); page.wait_for_timeout(3000)
        reopened = e is not None and TEXT in e.inner_text("body")
        print("reopened:", reopened)
        dav(path, "DELETE")
        b.close()
        print("docs ok:", saved and reopened)
        sys.exit(0 if saved and reopened else 1)

if __name__ == "__main__":
    main()
