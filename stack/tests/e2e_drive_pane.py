"""Drive's reading pane (bulwark-sftpgo SPEC F19): selecting a file with a preview or an
editor opens it beside the list; unsaved changes are asked about; a narrow window keeps the
buttons. Makes a folder and removes it.
Usage: E2E_USER=alice python e2e_drive_pane.py"""
import io, json, re, sys, time, urllib.parse, zipfile
from playwright.sync_api import sync_playwright
sys.path.insert(0, "/tests")
from e2e_plugin import sign_in, D
from e2e_page import page_frame
from e2e_view import dav, png, pdf

TOP = f"pane check {int(time.time())}"
LEAVE = "Close without saving"

def docx(text):
    """The smallest Word document with one line."""
    ns = "http://schemas.openxmlformats.org"
    parts = {"[Content_Types].xml": f'<Types xmlns="{ns}/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Override PartName="/word/document.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.document.main+xml"/></Types>',
             "_rels/.rels": f'<Relationships xmlns="{ns}/package/2006/relationships"><Relationship Id="rId1" Type="{ns}/officeDocument/2006/relationships/officeDocument" Target="word/document.xml"/></Relationships>',
             "word/document.xml": f'<w:document xmlns:w="{ns}/wordprocessingml/2006/main"><w:body><w:p><w:r><w:t>{text}</w:t></w:r></w:p></w:body></w:document>'}
    out = io.BytesIO()
    with zipfile.ZipFile(out, "w") as z:
        for name, body in parts.items(): z.writestr(name, body)
    return out.getvalue()

def main():
    dav(TOP + "/", "MKCOL")
    dav(f"{TOP}/letter.docx", "PUT", docx("Dear client"))
    dav(f"{TOP}/board.excalidraw", "PUT", json.dumps({"type": "excalidraw", "version": 2, "elements": [], "appState": {}, "files": {}}).encode())
    dav(f"{TOP}/plain.txt", "PUT", b"first line\n"); dav(f"{TOP}/notes.md", "PUT", b"# Title\n\nSome text.\n")
    dav(f"{TOP}/pic.png", "PUT", png(400, 300)); dav(f"{TOP}/doc.pdf", "PUT", pdf()); dav(f"{TOP}/stuff.zip", "PUT", b"PK\x05\x06" + b"\0" * 18)
    url = f"https://mail.{D}/en/apps/drive/files/" + urllib.parse.quote(TOP)
    ok = {}
    try:
        with sync_playwright() as p:
            page = p.chromium.launch().new_context(viewport={"width": 1500, "height": 900}).new_page()
            errors = []; page.on("pageerror", lambda e: errors.append(str(e)[:300]))
            sign_in(page); page.wait_for_timeout(1500)
            page.goto(url, wait_until="load"); f = page_frame(page, "plain.txt", 40); page.wait_for_timeout(1000)
            listing = f.get_by_test_id("drive-list"); pane = f.get_by_test_id("drive-pane"); editor = f.get_by_test_id("drive-text-editor")
            row = lambda name: listing.get_by_text(name, exact=True).last
            at = lambda name: urllib.parse.unquote(page.url).endswith(f"/{TOP}/{name}")
            def open_(name): row(name).click(); page.wait_for_timeout(3500)
            wide = listing.bounding_box()["width"]
            ok["no pane before a file is chosen"] = pane.count() == 0
            open_("plain.txt")
            ok["text opens beside the list"] = pane.count() == 1 and editor.input_value() == "first line\n" and at("plain.txt")
            ok["the list stays"] = all(row(n).is_visible() for n in ("pic.png", "doc.pdf", "stuff.zip")) and listing.bounding_box()["width"] < wide / 2
            page.screenshot(path="/out/pane-text.png")
            open_("plain.txt")
            ok["clicking it again keeps it"] = pane.count() == 1 and at("plain.txt")
            open_("pic.png")
            ok["picture"] = f.get_by_test_id("drive-image").count() == 1 and f.get_by_test_id("pane-name").inner_text() == "pic.png"
            page.screenshot(path="/out/pane-image.png")
            open_("doc.pdf"); page.wait_for_timeout(2000)
            viewer = next((fr for fr in page.frames if fr.url.endswith("/pdf.html")), None)
            ok["pdf with its controls"] = bool(viewer) and viewer.locator(".page canvas").count() == 1 and f.get_by_test_id("pdf-pages").inner_text() == "of 1"
            page.screenshot(path="/out/pane-pdf.png")
            box, inside = pane.bounding_box(), f.get_by_test_id("pdf-controls").bounding_box()
            ok["controls fit in the pane"] = inside["x"] >= box["x"] and inside["x"] + inside["width"] <= box["x"] + box["width"] + 1
            open_("notes.md"); page.wait_for_timeout(3000)
            md = next((fr for fr in page.frames if fr.url.endswith("/md.html")), None)
            ok["markdown opens in its editor"] = bool(md) and md.locator(".toastui-editor-ww-container .ProseMirror h1").inner_text() == "Title"
            page.screenshot(path="/out/pane-md.png")
            state = f.get_by_test_id("pane-state")
            open_("letter.docx"); page.wait_for_timeout(5000)
            word = next((fr for fr in page.frames if fr.url.startswith(f"https://text.{D}/")), None)
            ok["a Word document opens in its editor"] = bool(word) and "Dear client" in word.inner_text("body") and state.inner_text() == "Saved"
            page.screenshot(path="/out/pane-docx.png")
            open_("board.excalidraw"); page.wait_for_timeout(5000)
            board = next((fr for fr in page.frames if fr.url.startswith(f"https://draw.{D}/?embed=1")), None)
            ok["a whiteboard opens in its editor"] = bool(board) and board.locator("canvas").count() >= 1 and state.inner_text() == "Saved"
            page.screenshot(path="/out/pane-board.png")
            open_("stuff.zip")
            ok["no preview, no pane"] = pane.count() == 0 and f.get_by_role("button", name="Extract").count() == 1
            # Unsaved changes.
            open_("plain.txt"); editor.fill("changed\n"); row("pic.png").click(); page.wait_for_timeout(1000)
            dialog = page.get_by_role("dialog")
            ok["asked before leaving changes"] = dialog.get_by_role("button", name=LEAVE).count() == 1
            page.screenshot(path="/out/pane-ask.png")
            dialog.get_by_role("button", name="Cancel").click(); page.wait_for_timeout(1000)
            ok["cancel stays"] = at("plain.txt") and editor.input_value() == "changed\n"
            pane.get_by_role("button", name="Save").click(); page.wait_for_timeout(3000)
            ok["saved from the pane"] = dav(f"{TOP}/plain.txt", "GET")[1] == b"changed\n" and editor.input_value() == "changed\n"
            editor.fill("thrown away\n"); row("pic.png").click(); page.wait_for_timeout(800)
            page.get_by_role("dialog").get_by_role("button", name=LEAVE).click(); page.wait_for_timeout(3000)
            ok["leaving drops them"] = at("pic.png") and dav(f"{TOP}/plain.txt", "GET")[1] == b"changed\n"
            open_("plain.txt"); editor.fill("gone too\n"); row("stuff.zip").click(); page.wait_for_timeout(800)
            page.get_by_role("dialog").get_by_role("button", name=LEAVE).click(); page.wait_for_timeout(3000)
            ok["and the pane closes for a file without one"] = at("stuff.zip") and pane.count() == 0
            open_("pic.png")
            # The line between list and pane.
            before = listing.bounding_box()["width"]
            f.get_by_test_id("pane-divider").focus(); page.keyboard.press("ArrowRight"); page.keyboard.press("ArrowRight"); page.wait_for_timeout(300)
            ok["resize by keyboard"] = abs(listing.bounding_box()["width"] - before - 48) < 2
            handle = f.get_by_test_id("pane-divider").bounding_box()
            page.mouse.move(handle["x"] + 2, handle["y"] + 200); page.mouse.down(); page.mouse.move(handle["x"] - 40, handle["y"] + 220, steps=6); page.mouse.up(); page.wait_for_timeout(300)
            ok["resize by dragging"] = listing.bounding_box()["width"] < before + 30
            page.keyboard.press("Tab"); f.get_by_test_id("pane-divider").dblclick(); page.wait_for_timeout(300)
            pane.get_by_role("button", name="Open full size").click(); page.wait_for_timeout(3000)
            ok["open full size"] = "/~view/" in page.url
            f = page_frame(page, "pic.png"); f.get_by_role("button", name="Close").first.click(); page.wait_for_timeout(3000)
            f = page_frame(page, "plain.txt"); listing = f.get_by_test_id("drive-list"); pane = f.get_by_test_id("drive-pane")
            ok["back beside the list"] = pane.count() == 1 and at("pic.png")
            pane.get_by_role("button", name="Close").click(); page.wait_for_timeout(2000)
            ok["close gives the list its room back"] = pane.count() == 0 and urllib.parse.unquote(page.url).endswith(TOP) and listing.bounding_box()["width"] > wide - 5
            page.goto(url + "/doc.pdf", wait_until="load"); f = page_frame(page, "doc.pdf", 40); page.wait_for_timeout(4000)
            ok["a link to a file opens it"] = f.get_by_test_id("drive-pane").count() == 1
            page.emulate_media(color_scheme="dark"); page.evaluate("() => document.documentElement.classList.add('dark')")
            page.goto(url + "/plain.txt", wait_until="load"); page_frame(page, "plain.txt", 40); page.wait_for_timeout(3500); page.screenshot(path="/out/pane-dark.png")
            page.set_viewport_size({"width": 700, "height": 900}); page.wait_for_timeout(2500)
            f = page_frame(page, "plain.txt")
            ok["narrow: the buttons, no pane"] = f.get_by_test_id("drive-pane").count() == 0 and f.get_by_role("button", name="Preview").count() == 1
            page.screenshot(path="/out/pane-narrow.png")
            ok["no page errors"] = not errors
            if errors: print(errors[:3])
    finally:
        dav(TOP + "/", "DELETE")
        for name, passed in ok.items(): print("PASS" if passed else "FAIL", name)
        print("drive pane ok:", len(ok) == 24 and all(ok.values()))

if __name__ == "__main__":
    main()
