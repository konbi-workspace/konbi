"""Drive's PDF reader (bulwark-sftpgo 0.27.0, konbi draw 0.4.0): text selected and copied,
searched, the page and zoom controls in Drive's toolbar, links of the document, light, dark
and phone. Makes its own PDF in a new folder (and removes it).
Usage: E2E_USER=alice python e2e_pdf_reader.py"""
import re, sys, time, urllib.parse
from playwright.sync_api import sync_playwright
sys.path.insert(0, "/tests")
from e2e_plugin import sign_in, D
from e2e_page import page_frame
from e2e_view import dav

TOP = f"pdf reader check {int(time.time())}"
WEB, MAIL = "https://example.com/konbi-check", "claire@example.com"

def pdf():
    """Three pages of text in a font that isn't in the file; on the first, a web link, a mail
    link and a link to page 3."""
    link = lambda y, action: f"<< /Type /Annot /Subtype /Link /Rect [60 {y} 400 {y + 24}] /Border [0 0 0] {action} >>"
    objs = {1: "<< /Type /Catalog /Pages 2 0 R >>", 2: "<< /Type /Pages /Kids [3 0 R 4 0 R 5 0 R] /Count 3 >>",
            6: "<< /Type /Font /Subtype /Type1 /BaseFont /Times-Roman >>",
            10: link(560, f"/A << /S /URI /URI ({WEB}) >>"), 11: link(520, f"/A << /S /URI /URI (mailto:{MAIL}) >>"), 12: link(480, "/Dest [5 0 R /Fit]")}
    texts = {1: [(700, "Selectable words of the first page"), (660, "The beam arrives on Tuesday."), (566, "Open the web page"), (526, "Write to Claire"), (486, "Go to page three")],
             2: [(700, "The second page speaks of the beam too.")], 3: [(700, "Third page: the last beam.")]}
    for n in (1, 2, 3):
        annots = " /Annots [10 0 R 11 0 R 12 0 R]" if n == 1 else ""
        objs[2 + n] = f"<< /Type /Page /Parent 2 0 R /MediaBox [0 0 595 842] /Contents {6 + n} 0 R /Resources << /Font << /F1 6 0 R >> >>{annots} >>"
        s = "".join(f"BT /F1 22 Tf 60 {y} Td ({words}) Tj ET\n" for y, words in texts[n])
        objs[6 + n] = f"<< /Length {len(s)} >>\nstream\n{s}endstream"
    out = b"%PDF-1.4\n"; offsets = []
    for i in sorted(objs):
        offsets.append(len(out)); out += f"{i} 0 obj\n{objs[i]}\nendobj\n".encode()
    x = len(out)
    out += f"xref\n0 {len(objs) + 1}\n0000000000 65535 f \n".encode() + b"".join(f"{o:010d} 00000 n \n".encode() for o in offsets)
    return out + f"trailer\n<< /Size {len(objs) + 1} /Root 1 0 R >>\nstartxref\n{x}\n%%EOF\n".encode()

ok = {}
def until(test, page, seconds=15):
    for _ in range(seconds * 4):
        try:
            if test(): return True
        except Exception: pass
        page.wait_for_timeout(250)
    return False

dav(TOP + "/", "MKCOL"); dav(f"{TOP}/doc.pdf", "PUT", pdf())
try:
    with sync_playwright() as p:
        browser = p.chromium.launch()
        context = browser.new_context(viewport={"width": 1400, "height": 900})
        context.route("https://example.com/**", lambda r: r.fulfill(status=200, body="ok"))
        page = context.new_page()
        errors, missing = [], []
        page.on("pageerror", lambda e: errors.append(str(e)[:300]))
        page.on("response", lambda r: r.status >= 400 and f"draw.{D}" in r.url and missing.append(f"{r.status} {r.url}"))
        sign_in(page); page.wait_for_timeout(1500)
        def open_(path):
            page.goto(f"https://mail.{D}/en/apps/drive/files/~view/" + urllib.parse.quote(path), wait_until="load")
            page.wait_for_timeout(2500)
            f = page_frame(page, path.rsplit("/", 1)[-1], 40)
            until(lambda: f.get_by_test_id("pdf-controls").count() == 1, page, 30)
            v = next(x for x in page.frames if x.url.endswith("/pdf.html"))
            until(lambda: v.locator(".page[data-page-number='1'] .textLayer span").count() > 0, page, 30)
            page.wait_for_timeout(800)
            return f, v
        f, v = open_(f"{TOP}/doc.pdf")
        number, found = f.get_by_test_id("pdf-page"), f.get_by_test_id("pdf-found")
        ok["controls in Drive's toolbar"] = number.input_value() == "1" and f.get_by_test_id("pdf-pages").inner_text() == "of 3"
        words = v.locator(".textLayer span", has_text="Selectable words")
        ok["the text is there"] = words.count() == 1
        page.screenshot(path="/out/pdf.png")
        # Select with the mouse, copy with the keyboard, paste into Drive's search box.
        box = words.bounding_box()
        page.mouse.move(box["x"] + 1, box["y"] + box["height"] / 2); page.mouse.down()
        page.mouse.move(box["x"] + box["width"] - 1, box["y"] + box["height"] / 2, steps=12); page.mouse.up()
        selected = v.evaluate("() => String(getSelection())")
        ok["text is selected with the mouse"] = "Selectable words of the first page" in selected
        page.screenshot(path="/out/pdf-selected.png")
        page.keyboard.press("Control+c")
        page.keyboard.press("Control+f")                    # in the pages: opens Drive's search
        search = f.get_by_role("searchbox")
        ok["Ctrl+F opens the search"] = until(lambda: search.count() == 1 and search.evaluate("e => e === document.activeElement"), page)
        page.keyboard.press("Control+v")
        ok["and the copy is pasted"] = until(lambda: "Selectable words of the first page" in search.input_value(), page, 5)
        if not ok["and the copy is pasted"]: print("selected:", repr(selected), "pasted:", repr(search.input_value()))
        search.fill("beam")
        ok["search counts the matches"] = until(lambda: found.inner_text() == "1 of 3", page)
        page.keyboard.press("Enter")
        ok["Enter goes to the next"] = until(lambda: found.inner_text() == "2 of 3", page)
        page.keyboard.press("Shift+Enter")
        ok["Shift+Enter to the one before"] = until(lambda: found.inner_text() == "1 of 3", page)
        ok["matches are marked"] = v.locator(".textLayer .highlight").count() >= 1
        page.screenshot(path="/out/pdf-search.png")
        search.fill("nowhere to be found")
        ok["says when there is none"] = until(lambda: found.inner_text() == "No match", page)
        page.keyboard.press("Escape")
        ok["Escape closes the search"] = until(lambda: f.get_by_test_id("pdf-search").count() == 0, page) and v.locator(".textLayer .highlight").count() == 0
        number.fill("3"); number.press("Enter")
        top = lambda n: v.evaluate(f"() => document.querySelector(\".page[data-page-number='{n}']\").getBoundingClientRect().top")
        ok["goes to a page by its number"] = until(lambda: abs(top(3)) < 60 and number.input_value() == "3", page)
        number.fill("1"); number.press("Enter"); page.wait_for_timeout(800)
        percent = lambda: int(f.get_by_test_id("pdf-percent").inner_text().rstrip("%"))
        before = percent(); f.get_by_role("button", name="Zoom in").click()
        ok["zooms in"] = until(lambda: percent() > before, page)
        f.get_by_role("button", name="Zoom out").click(); f.get_by_role("button", name="Zoom out").click()
        ok["and out"] = until(lambda: percent() < before, page)
        f.get_by_role("button", name="Fit the page").click()
        height = lambda: v.evaluate("() => [document.querySelector('.page').getBoundingClientRect().height, innerHeight]")
        ok["fits the whole page"] = until(lambda: height()[0] <= height()[1], page)
        f.get_by_role("button", name="Fit the width").click(); page.wait_for_timeout(800)
        v.locator(".annotationLayer a[href^='#']").click()
        ok["a link within the document"] = until(lambda: number.input_value() == "3", page)
        number.fill("1"); number.press("Enter"); page.wait_for_timeout(1000)
        with context.expect_page(timeout=10000) as opened:
            v.locator(".annotationLayer a[href^='https:']").click()
        tab = opened.value
        ok["a web link opens a new tab"] = until(lambda: tab.url == WEB, page)
        tab.close(); page.wait_for_timeout(500)
        ok["and the reader stays"] = "/apps/drive/files/~view/" in page.url and v.url.endswith("/pdf.html")
        v.locator(".annotationLayer a[href^='mailto:']").click()
        ok["a mail link starts a message"] = until(lambda: "/apps/drive" not in page.url and page.get_by_text(MAIL).count() > 0, page)
        page.screenshot(path="/out/pdf-mail.png")
        # A real document of the example project, as it looks.
        sample = "Lambert house renovation/02 Survey/Structural survey.pdf"
        f, v = open_(sample); page.screenshot(path="/out/pdf-sample.png")
        page.evaluate("() => document.documentElement.classList.add('dark')"); page.wait_for_timeout(300)
        page.evaluate("() => localStorage.setItem('theme-storage', JSON.stringify({state: {theme: 'dark'}, version: 0}))")
        f, v = open_(sample); f.get_by_role("button", name="Search in the document").click(); page.wait_for_timeout(800)
        page.screenshot(path="/out/pdf-dark.png")
        page.evaluate("() => localStorage.removeItem('theme-storage')")
        page.set_viewport_size({"width": 390, "height": 800})
        f, v = open_(sample); page.screenshot(path="/out/pdf-phone.png")
        wide = lambda x: x.evaluate("() => document.documentElement.scrollWidth <= innerWidth")
        ok["fits a phone"] = wide(f) and f.get_by_role("button", name="Search in the document").bounding_box()["x"] < 390
        ok["no page errors"] = not errors
        ok["no missing viewer files"] = not missing
        if errors or missing: print(errors[:3], missing[:5])
        browser.close()
finally:
    dav(TOP + "/", "DELETE")
for name, passed in ok.items(): print("PASS" if passed else "FAIL", name)
print("pdf reader ok:", len(ok) == 22 and all(ok.values()), len(ok))
sys.exit(0 if len(ok) == 22 and all(ok.values()) else 1)
