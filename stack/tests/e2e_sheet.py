"""Spreadsheets in Drive (konbi sheet: open-xlsx-editor on draw.$BASE_DOMAIN/sheet.html).

New > Spreadsheet -> the editor opens at /apps/drive/files/~edit/<name>.xlsx and creates
the file; type numbers and a sum, Save; the .xlsx in SFTPGo holds them; reload -> they are
back. A file opened in the reading pane, edited and saved with Ctrl+S, keeps a part the
editor knows nothing about byte for byte.
"""
import base64, io, re, sys, time, zipfile, urllib.parse, urllib.request
from playwright.sync_api import sync_playwright
sys.path.insert(0, "/tests")
from e2e_plugin import sign_in, D, USER, PW
from e2e_page import page_frame, dav

STAMP = int(time.time())
NAME, OTHER = f"sheet check {STAMP}", f"sheet kept {STAMP}"
KEPT = ("customXml/konbi.xml", b"<konbi>left as it was</konbi>")

def request(path, data=None):
    r = urllib.request.Request(f"https://dav.{D}{path}", data=data, method="PUT" if data is not None else "GET",
        headers={"Authorization": "Basic " + base64.b64encode(f"{USER}:{PW}".encode()).decode()})
    return urllib.request.urlopen(r).read()

def parts(path):
    z = zipfile.ZipFile(io.BytesIO(request(path)))
    return {n: z.read(n) for n in z.namelist()}

def value(book, ref):
    m = re.search(rf'<c r="{ref}"[^>]*?(?:/>|>(.*?)</c>)', book["xl/worksheets/sheet1.xml"].decode())
    v = re.search(r"<v>(.*?)</v>", (m and m[1]) or "")
    return v[1] if v else None

def editor(page, t=30):
    """The spreadsheet editor's frame, once a workbook is shown in it."""
    for _ in range(t * 2):
        for f in page.frames:
            if f.url.startswith(f"https://draw.{D}/sheet.html"):
                try:
                    if f.locator(".oxe-grid").count() and f.locator(".oxe-grid").first.is_visible(): return f
                except Exception: pass
        page.wait_for_timeout(500)
    return None

def main():
    ok, errors = {}, []
    path, other = ("/" + urllib.parse.quote(n + ".xlsx") for n in (NAME, OTHER))
    with sync_playwright() as p:
        b = p.chromium.launch()
        page = b.new_page(viewport={"width": 1500, "height": 900})
        page.on("console", lambda m: errors.append(m.text[:200]) if "Content Security Policy" in m.text else None)
        try:
            sign_in(page); page.wait_for_timeout(2000)
            page.goto(f"https://mail.{D}/en/apps/drive/files", wait_until="load")
            f = page_frame(page, "My files"); page.wait_for_timeout(1000)
            f.get_by_role("button", name="New", exact=True).first.click(); f.get_by_role("menuitem", name="Spreadsheet", exact=True).click(); page.wait_for_timeout(800)
            page.get_by_role("dialog").locator("input").first.fill(NAME); page.keyboard.press("Enter")
            page.wait_for_url(re.compile(r"/~edit/sheet%20check%20\d+\.xlsx$"), timeout=15000)
            e = editor(page); f = page_frame(page, "Saved", 20)
            ok["new file created"] = bool(e and f) and "xl/workbook.xml" in parts(path)
            page.screenshot(path="/out/sheet-new.png")
            e.locator(".oxe-grid").click(position={"x": 60, "y": 30})                # A1
            for entry in ("1200", "300"): page.keyboard.type(entry); page.keyboard.press("Enter")
            page.keyboard.type("=SUM(A1:A2)")                                        # still being typed when Save is clicked
            f = page_frame(page, "Unsaved changes", 10); ok["unsaved is told"] = f is not None
            f.get_by_role("button", name="Save").click()
            ok["saved"] = page_frame(page, "Saved", 15) is not None
            page.wait_for_timeout(1000)
            book = parts(path)
            ok["numbers and sum in the file"] = (value(book, "A1"), value(book, "A2"), value(book, "A3")) == ("1200", "300", "1500")
            page.screenshot(path="/out/sheet-saved.png")
            page.reload(wait_until="load"); page.wait_for_timeout(3000)
            e = editor(page); page.wait_for_timeout(1500)
            ok["reopened"] = e is not None and "1500" in e.locator(".oxe-grid").inner_text()
            # a file with something the editor doesn't know, from the reading pane
            buffer = io.BytesIO()
            with zipfile.ZipFile(buffer, "w", zipfile.ZIP_DEFLATED) as z:
                for n, data in book.items(): z.writestr(n, data)
                z.writestr(*KEPT)
            request(other, buffer.getvalue())
            page.goto(f"https://mail.{D}/en/apps/drive/files{other}", wait_until="load"); page.wait_for_timeout(3000)
            e = editor(page); f = page_frame(page, "Saved", 20)
            ok["opens in the pane"] = bool(e and f) and f.get_by_test_id("drive-pane").count() == 1
            e.locator(".oxe-grid").click(position={"x": 60, "y": 110})               # A5
            page.keyboard.type("7"); page.keyboard.press("Enter"); page_frame(page, "Unsaved changes", 10)
            page.keyboard.press("Control+s")
            ok["Ctrl+S saves"] = page_frame(page, "Saved", 15) is not None
            page.wait_for_timeout(1000)
            after = parts(other)
            ok["edit in the file"] = value(after, "A5") == "7" and value(after, "A3") == "1500"
            ok["unknown part kept"] = after.get(KEPT[0]) == KEPT[1]
            ok["only the sheet changed"] = [n for n in after if after[n] != {**book, KEPT[0]: KEPT[1]}.get(n)] == ["xl/worksheets/sheet1.xml"]
            page.screenshot(path="/out/sheet-pane.png")
            ok["policy never broken"] = not errors
        finally:
            for k, v in ok.items(): print(f"{k}: {bool(v)}")
            for err in errors[:5]: print("CONSOLE", err)
            for path_ in (path, other): dav(path_, "DELETE")
            b.close()
    good = len(ok) == 11 and all(ok.values())
    print("sheet ok:", good)
    sys.exit(0 if good else 1)

if __name__ == "__main__":
    main()
