"""PDF tools in the SFTPGo app (Stirling-PDF behind Bulwark's proxy).

A text file in a new folder -> Convert to PDF -> PDF tools: compress (new file),
split (folder of parts), merge with the compressed copy, protect (replace the original).
Each result is checked over WebDAV.
"""
import base64, re, sys, time, urllib.parse, urllib.request
from playwright.sync_api import sync_playwright
sys.path.insert(0, "/tests")
from e2e_plugin import sign_in, D, USER, PW
from e2e_page import page_frame
from e2e_m2 import button

DIR = f"pdf check {int(time.time())}"
AUTH = {"Authorization": "Basic " + base64.b64encode(f"{USER}:{PW}".encode()).decode()}

def dav(path, method="GET", data=None):
    r = urllib.request.Request(f"https://dav.{D}/" + urllib.parse.quote(path), data=data, method=method, headers=AUTH)
    try:
        with urllib.request.urlopen(r) as res: return res.status, res.read()
    except urllib.error.HTTPError as e: return e.code, b""

def listing(folder):
    _, body = dav(folder + "/", "PROPFIND")
    return sorted(urllib.parse.unquote(h).rstrip("/").split("/")[-1] for h in re.findall(r"<D:href>([^<]+)</D:href>", body.decode(), re.I))[1:] if body else []

def pdf_tools(page, f, file, tool, fill=None, tick=None, replace=False):
    f.get_by_text(file, exact=True).last.click(); page.wait_for_timeout(1200)
    f = page_frame(page, "PDF tools"); f.get_by_role("button", name="PDF tools").click()
    d = page_frame(page, "Compression") ; d.locator("select").first.select_option(tool); page.wait_for_timeout(600)
    if fill: d.locator("input").last.fill(fill)
    if tick: d.get_by_text(tick, exact=True).last.click(); page.wait_for_timeout(400)
    if replace: d.get_by_role("checkbox").last.click()
    run = {"compress": "Compress", "split": "Split", "merge": "Merge", "protect": "Protect"}[tool]
    button(page, d, run).click()
    page.wait_for_timeout(9000)
    return page_frame(page, "My files")

def main():
    dav(DIR, "MKCOL"); dav(f"{DIR}/notes.txt", "PUT", ("Konbi PDF tools\n" * 400).encode())
    ok = {}
    with sync_playwright() as p:
        b = p.chromium.launch(); page = b.new_page(viewport={"width": 1400, "height": 900})
        sign_in(page); page.wait_for_timeout(2000)
        page.goto(f"https://mail.{D}/en/apps/sftpgo/files/{urllib.parse.quote(DIR)}/notes.txt", wait_until="load")
        f = page_frame(page, "notes.txt"); page.wait_for_timeout(1000); f.get_by_role("button", name="File actions").click(); page.wait_for_timeout(300); page.screenshot(path="/out/file-menu.png") if len(sys.argv) > 2 else None; f.get_by_role("menuitem", name="Convert to PDF").click()
        page.wait_for_url(re.compile(r"notes\.pdf$"), timeout=60000)
        st, body = dav(f"{DIR}/notes.pdf"); ok["convert"] = body[:5] == b"%PDF-"
        page.goto(f"https://mail.{D}/en/apps/sftpgo/files/{urllib.parse.quote(DIR)}", wait_until="load"); f = page_frame(page, "My files"); page.wait_for_timeout(1500)
        f = pdf_tools(page, f, "notes.pdf", "compress")
        st, body = dav(f"{DIR}/notes (compressed).pdf"); ok["compress"] = body[:5] == b"%PDF-"
        page.goto(f"https://mail.{D}/en/apps/sftpgo/files/{urllib.parse.quote(DIR)}", wait_until="load"); f = page_frame(page, "My files"); page.wait_for_timeout(1500)
        f = pdf_tools(page, f, "notes.pdf", "split")
        parts = listing(f"{DIR}/notes (parts)"); ok["split"] = len(parts) >= 2 and all(x.endswith(".pdf") for x in parts)
        page.goto(f"https://mail.{D}/en/apps/sftpgo/files/{urllib.parse.quote(DIR)}", wait_until="load"); f = page_frame(page, "My files"); page.wait_for_timeout(1500)
        f = pdf_tools(page, f, "notes.pdf", "merge", tick="notes (compressed).pdf")
        st, merged = dav(f"{DIR}/notes (merged).pdf"); _, one = dav(f"{DIR}/notes.pdf")
        ok["merge"] = merged[:5] == b"%PDF-" and merged.count(b"/Type /Page\n") + merged.count(b"/Type/Page") >= one.count(b"/Type /Page\n") + one.count(b"/Type/Page")
        page.goto(f"https://mail.{D}/en/apps/sftpgo/files/{urllib.parse.quote(DIR)}", wait_until="load"); f = page_frame(page, "My files"); page.wait_for_timeout(1500)
        f = pdf_tools(page, f, "notes.pdf", "protect", fill="secret-1234", replace=True)
        _, prot = dav(f"{DIR}/notes.pdf"); ok["protect"] = b"/Encrypt" in prot and "notes (protected).pdf" not in listing(DIR)
        b.close()
    for d in sorted(listing(DIR), reverse=True):
        if d == "notes (parts)":
            for x in listing(f"{DIR}/{d}"): dav(f"{DIR}/{d}/{x}", "DELETE")
        dav(f"{DIR}/{d}", "DELETE")
    dav(DIR, "DELETE")
    print("steps:", ok)
    good = len(ok) == 5 and all(ok.values())
    print("pdf ok:", good)
    sys.exit(0 if good else 1)

if __name__ == "__main__":
    main()
