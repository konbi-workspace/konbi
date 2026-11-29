"""Preview in Drive (bulwark-sftpgo SPEC F14): text (edit + save), a picture, a PDF (konbi
PDF viewer, pdf.js); Markdown in the konbi Markdown editor (Toast UI): open, edit, save."""
import base64, sys, time, urllib.parse, urllib.request, zlib, struct
from playwright.sync_api import sync_playwright
sys.path.insert(0, "/tests")
from e2e_plugin import sign_in, D, USER, PW
from e2e_page import page_frame

TOP = f"view check {int(time.time())}"
AUTH = {"Authorization": "Basic " + base64.b64encode(f"{USER}:{PW}".encode()).decode()}

def dav(path, method, data=None):
    r = urllib.request.Request(f"https://dav.{D}/" + urllib.parse.quote(path), method=method, headers=AUTH, data=data)
    try:
        with urllib.request.urlopen(r) as res: return res.status, res.read()
    except urllib.error.HTTPError as e: return e.code, b""

def png(w=40, h=30):
    raw = b"".join(b"\x00" + b"\xff\x80\x00" * w for _ in range(h))
    chunk = lambda t, d: struct.pack(">I", len(d)) + t + d + struct.pack(">I", zlib.crc32(t + d) & 0xffffffff)
    return b"\x89PNG\r\n\x1a\n" + chunk(b"IHDR", struct.pack(">IIBBBBB", w, h, 8, 2, 0, 0, 0)) + chunk(b"IDAT", zlib.compress(raw)) + chunk(b"IEND", b"")

def pdf():
    objs = ["<< /Type /Catalog /Pages 2 0 R >>", "<< /Type /Pages /Kids [3 0 R] /Count 1 >>",
            "<< /Type /Page /Parent 2 0 R /MediaBox [0 0 300 200] /Contents 4 0 R /Resources << /Font << /F1 5 0 R >> >> >>",
            None, "<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>"]
    stream = b"BT /F1 24 Tf 40 100 Td (Hello PDF) Tj ET"
    out = b"%PDF-1.4\n"; offs = []
    for i, o in enumerate(objs, 1):
        offs.append(len(out))
        body = (f"<< /Length {len(stream)} >>\nstream\n".encode() + stream + b"\nendstream") if o is None else o.encode()
        out += f"{i} 0 obj\n".encode() + body + b"\nendobj\n"
    x = len(out)
    out += f"xref\n0 {len(objs)+1}\n0000000000 65535 f \n".encode() + b"".join(f"{o:010d} 00000 n \n".encode() for o in offs)
    return out + f"trailer\n<< /Size {len(objs)+1} /Root 1 0 R >>\nstartxref\n{x}\n%%EOF\n".encode()

def open_view(page, name):
    page.goto(f"https://mail.{D}/en/apps/drive/files/~view/" + urllib.parse.quote(f"{TOP}/{name}"), wait_until="load")
    page.wait_for_timeout(4000)
    return page_frame(page, "My files")

def main():
    dav(TOP + "/", "MKCOL")
    dav(f"{TOP}/notes.md", "PUT", "# Title\n\nSome **bold** and a [link](https://example.com).\n\n- [x] done\n- todo\n\n| a | b |\n|---|---|\n| 1 | 2 |\n".encode())
    dav(f"{TOP}/plain.txt", "PUT", "héllo\n".encode())
    dav(f"{TOP}/pic.png", "PUT", png()); dav(f"{TOP}/doc.pdf", "PUT", pdf())
    shots = len(sys.argv) > 1
    ok = {}
    with sync_playwright() as p:
        b = p.chromium.launch(); page = b.new_page(viewport={"width": 1400, "height": 900})
        sign_in(page); page.wait_for_timeout(2000)
        # The Preview button on a selected file.
        page.goto(f"https://mail.{D}/en/apps/drive/files/" + urllib.parse.quote(f"{TOP}/plain.txt"), wait_until="load")
        page.wait_for_timeout(4000)
        f = page_frame(page, "My files")
        f.get_by_role("button", name="Preview").click(); page.wait_for_timeout(2500)
        ed = f.locator("[data-testid=drive-text-editor]")
        ok["text"] = ed.input_value() == "héllo\n"
        ed.fill("changed\n"); f.get_by_role("button", name="Save").click(); page.wait_for_timeout(2500)
        ok["text saved"] = dav(f"{TOP}/plain.txt", "GET")[1] == b"changed\n"
        page.screenshot(path="/out/view-text.png") if shots else None
        page.goto(f"https://mail.{D}/en/apps/drive/files/~edit/" + urllib.parse.quote(f"{TOP}/notes.md"), wait_until="load")
        page.wait_for_timeout(6000)
        md = next((fr for fr in page.frames if fr.url.endswith("/md.html")), None)
        ww = md.locator(".toastui-editor-ww-container .ProseMirror") if md else None
        ok["markdown"] = bool(md) and ww.locator("h1").inner_text() == "Title" and ww.locator("table").count() == 1 \
            and ww.locator("strong").count() == 1
        page.screenshot(path="/out/view-md.png") if shots else None
        ww.locator("h1").click(); md.press(".toastui-editor-ww-container .ProseMirror", "End"); page.keyboard.type(" edited")
        page.wait_for_timeout(500)
        f = page_frame(page, "My files"); f.get_by_role("button", name="Save").click(); page.wait_for_timeout(3000)
        ok["markdown saved"] = dav(f"{TOP}/notes.md", "GET")[1].decode().startswith("# Title edited")
        f = open_view(page, "pic.png")
        img = f.locator("[data-testid=drive-image]")
        ok["image"] = img.count() == 1 and f.evaluate("() => { const i = document.querySelector('[data-testid=drive-image]'); return i && i.naturalWidth }") == 40
        page.screenshot(path="/out/view-image.png") if shots else None
        f = open_view(page, "doc.pdf"); page.wait_for_timeout(3000)
        viewer = next((fr for fr in page.frames if fr.url.endswith("/pdf.html")), None)
        f = page_frame(page, "doc.pdf")                 # the controls are Drive's (the reader: e2e_pdf_reader.py)
        ok["pdf"] = bool(viewer) and viewer.locator(".page canvas").count() == 1 and f.get_by_test_id("pdf-pages").inner_text() == "of 1" \
            and viewer.locator(".textLayer span", has_text="Hello PDF").count() == 1
        page.screenshot(path="/out/view-pdf.png") if shots else None
        b.close()
    print(ok)
    print("view ok:", all(ok.values()))

if __name__ == "__main__":
    main()
