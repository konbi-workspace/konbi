"""Image tools in Drive (bulwark-sftpgo SPEC F16), in the browser: resize 50%,
rotate 90°, convert to JPEG, compress; each result lands next to the picture."""
import struct, sys, time, urllib.parse
from playwright.sync_api import sync_playwright
sys.path.insert(0, "/tests")
from e2e_plugin import sign_in, D
from e2e_page import page_frame
from e2e_view import dav, png
from e2e_pdf import button

DIR = f"image check {int(time.time())}"

def size_of(data):
    if data[:8] == b"\x89PNG\r\n\x1a\n": return struct.unpack(">II", data[16:24])
    if data[:4] == b"RIFF" and data[8:12] == b"WEBP": return "webp"
    if data[:2] == b"\xff\xd8": return "jpeg"
    return None

RUN = {"resize": "Resize", "rotate": "Apply", "convert": "Convert", "compress": "Compress"}

def tool(page, name, select, fill=None):
    page.goto(f"https://mail.{D}/en/apps/drive/files/{urllib.parse.quote(f'{DIR}/{name}')}", wait_until="load")
    page.wait_for_timeout(3500)
    f = page_frame(page, "Image tools"); f.get_by_role("button", name="Image tools").click()
    d = page_frame(page, "Make the picture smaller"); d.locator("select").first.select_option(select); page.wait_for_timeout(600)
    if fill: fill(d)
    page.wait_for_timeout(400)
    button(page, d, RUN[select]).click()
    page.wait_for_timeout(3500)

def main():
    dav(DIR + "/", "MKCOL"); dav(f"{DIR}/pic.png", "PUT", png(40, 30))
    ok = {}
    with sync_playwright() as p:
        b = p.chromium.launch(); page = b.new_page(viewport={"width": 1400, "height": 900})
        sign_in(page); page.wait_for_timeout(2000)
        tool(page, "pic.png", "resize")
        ok["resize"] = size_of(dav(f"{DIR}/pic (resized).png", "GET")[1]) == (20, 15)
        tool(page, "pic.png", "rotate")
        ok["rotate"] = size_of(dav(f"{DIR}/pic (rotated).png", "GET")[1]) == (30, 40)
        tool(page, "pic.png", "convert", lambda d: d.get_by_text("JPEG", exact=True).last.click())
        ok["convert"] = size_of(dav(f"{DIR}/pic.jpg", "GET")[1]) == "jpeg"
        tool(page, "pic.png", "compress")
        ok["compress"] = size_of(dav(f"{DIR}/pic (compressed).webp", "GET")[1]) == "webp"
        page.screenshot(path="/out/image.png") if len(sys.argv) > 1 else None
        b.close()
    print(ok)
    print("image ok:", all(ok.values()))

if __name__ == "__main__":
    main()
