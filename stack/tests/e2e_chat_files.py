"""Files and link previews in the Chat app: attach, paste, drop, descriptions, limits,
pictures large, downloads, PDFs, video, and a link's preview (the Chat server reads
https://example.com). Run: sh tests/run_chat_talk.sh e2e_chat_files"""
import os, re, struct, sys, zlib
from playwright.sync_api import sync_playwright
sys.path.insert(0, "/tests")
from chat_browser import MARK, Person, finish, ok

def png(width, height, rgb):
    def chunk(kind, data): return struct.pack(">I", len(data)) + kind + data + struct.pack(">I", zlib.crc32(kind + data))
    rows = b"".join(b"\x00" + b"".join(bytes(((rgb[0] + x // 4) % 256, (rgb[1] + y // 3) % 256, rgb[2])) for x in range(width)) for y in range(height))
    return b"\x89PNG\r\n\x1a\n" + chunk(b"IHDR", struct.pack(">IIBBBBB", width, height, 8, 2, 0, 0, 0)) + chunk(b"IDAT", zlib.compress(rows)) + chunk(b"IEND", b"")

def pdf():
    objects = [b"<</Type/Catalog/Pages 2 0 R>>", b"<</Type/Pages/Kids[3 0 R]/Count 1>>", b"<</Type/Page/Parent 2 0 R/MediaBox[0 0 200 200]>>"]
    out, at = b"%PDF-1.4\n", []
    for n, body in enumerate(objects, 1): at.append(len(out)); out += b"%d 0 obj%sendobj\n" % (n, body)
    table = len(out)
    out += b"xref\n0 4\n0000000000 65535 f \n" + b"".join(b"%010d 00000 n \n" % a for a in at)
    return out + b"trailer<</Size 4/Root 1 0 R>>\nstartxref\n%d\n%%%%EOF" % table

def file(name, body, kind="text/plain"): return {"name": name, "mimeType": kind, "buffer": body}
def choose(who, *files): who.f.locator("section input[aria-label='Choose files']").set_input_files(list(files))
def waiting(who): return who.f.locator("[data-testid=waiting-file]")
def button(where, name): return where.get_by_role("button", name=name, exact=True)
def loaded(img): return img.count() >= 1 and img.first.evaluate("e => e.complete && e.naturalWidth > 0")
def viewer(who): return who.f.locator("[role=dialog][aria-modal=true]")
def clear(who):
    while waiting(who).count(): waiting(who).first.get_by_role("button", name=re.compile("^Remove ")).click()
def toast(who, text): return who.wait(lambda: who.page.get_by_text(text).count() >= 1, 10)
DROP = """([kinds, name]) => { const box = document.querySelector('section textarea'); const dt = new DataTransfer();
  dt.items.add(new File(['hello'], name, { type: 'text/plain' }));
  for (const kind of kinds) box.dispatchEvent(kind === 'paste' ? new ClipboardEvent(kind, { clipboardData: dt, bubbles: true, cancelable: true })
    : new DragEvent(kind, { dataTransfer: dt, bubbles: true, cancelable: true })); }"""

NOTES = f"notes for {MARK}\n".encode() * 80
BIG = os.urandom(3 * 1024 * 1024)
picture, second = png(800, 500, (30, 90, 160)), png(400, 600, (160, 60, 90))
WHAT = f"a blue square {MARK}"

with sync_playwright() as p:
    browser = p.chromium.launch()
    alice, bob = Person(browser, "alice"), Person(browser, "bob")
    alice.open("general"); bob.open("general")

    ok["the message box offers a file"] = alice.wait(lambda: button(alice.f, "Attach a file").count() == 1, 15)
    choose(alice, file("picture.png", picture, "image/png"), file("second.png", second, "image/png"), file("notes.txt", NOTES), file("paper.pdf", pdf(), "application/pdf"), file("spare.txt", b"spare"))
    ok["chosen files wait above the text"] = alice.wait(lambda: waiting(alice).count() == 5 and waiting(alice).locator("img").count() == 2, 10)
    button(alice.f, "Remove spare.txt").click()
    ok["one can be taken out"] = alice.wait(lambda: waiting(alice).count() == 4, 5)
    button(alice.f, "Describe picture.png").click()
    alice.f.get_by_role("textbox", name="Description of picture.png").fill(WHAT)
    alice.f.get_by_role("textbox", name="Description of picture.png").press("Enter")
    ok["a file takes a description"] = alice.wait(lambda: WHAT in waiting(alice).first.inner_text(), 5)
    ok["files alone can be sent"] = button(alice.f.locator("section"), "Send").is_enabled()
    alice.box().fill(f"files {MARK}")
    alice.page.wait_for_timeout(800); alice.page.screenshot(path="/out/files-waiting.png")
    alice.box().press("Enter")
    mine = bob.messages(f"files {MARK}")
    ok["they arrive in one message"] = bob.wait(lambda: mine.locator("[data-file]").count() == 4, 40)
    ok["the box is empty again"] = waiting(alice).count() == 0 and alice.box().input_value() == ""
    ok["pictures are shown"] = bob.wait(lambda: mine.locator("[data-file$='.png'] img").count() == 2 and all(mine.locator("[data-file$='.png'] img").evaluate_all("e => e.map(i => i.complete && i.naturalWidth > 0)")), 30)
    ok["with the description"] = WHAT in mine.inner_text() and mine.get_by_role("img", name=WHAT).count() == 1
    ok["other files with their size"] = bob.wait(lambda: "KB" in mine.locator("[data-file='notes.txt']").inner_text(), 20)
    ok["the writer sees them too"] = alice.wait(lambda: alice.messages(f"files {MARK}").locator("[data-file]").count() == 4 and alice.messages(f"files {MARK}").get_by_role("status").count() == 0, 20)
    bob.page.wait_for_timeout(1500); bob.page.screenshot(path="/out/files-message.png")

    button(mine, f"Open {WHAT}").click()
    large = viewer(bob).locator("img")
    ok["a picture opens large, as sent"] = bob.wait(lambda: loaded(large) and large.evaluate("e => e.naturalWidth") == 800, 20)
    bob.page.wait_for_timeout(800); bob.page.screenshot(path="/out/files-viewer.png")
    button(viewer(bob), "Next file").click()
    ok["the arrows go to the next"] = bob.wait(lambda: viewer(bob).locator("h3", has_text="second.png").count() == 1 and loaded(large), 20)
    bob.f.locator("body").press("ArrowLeft")
    ok["and back, by key"] = bob.wait(lambda: viewer(bob).locator("h3", has_text="picture.png").count() == 1, 10)
    ok["someone else's can't be removed"] = button(viewer(bob), "Remove file").count() == 0
    with bob.page.expect_download(timeout=30000) as got: button(viewer(bob), "Download").click()
    ok["the picture downloads"] = open(got.value.path(), "rb").read() == picture
    bob.f.locator("body").press("Escape")
    ok["Escape closes it"] = bob.wait(lambda: viewer(bob).count() == 0, 5)

    with bob.page.expect_download(timeout=30000) as got: button(mine, "Download notes.txt").click()
    ok["a file downloads under its name"] = got.value.suggested_filename == "notes.txt" and open(got.value.path(), "rb").read() == NOTES
    button(mine, "Open paper.pdf").click()
    shown = bob.page.get_by_role("dialog", name="paper.pdf")
    ok["a PDF opens in Bulwark's preview"] = bob.wait(lambda: shown.count() == 1, 30)
    bob.page.wait_for_timeout(2500); bob.page.screenshot(path="/out/files-pdf.png")
    bob.page.keyboard.press("Escape"); bob.wait(lambda: shown.count() == 0, 10)

    alice.f.evaluate(DROP, [["paste"], "pasted.txt"])
    ok["a pasted file waits"] = alice.wait(lambda: waiting(alice).filter(has_text="pasted.txt").count() == 1, 10)
    alice.f.evaluate(DROP, [["dragenter", "dragover"], "dropped.txt"])
    ok["dragging shows where to drop"] = alice.wait(lambda: alice.f.locator("[data-testid=drop-here]").count() == 1, 5)
    alice.page.screenshot(path="/out/files-drop.png")
    alice.f.evaluate(DROP, [["drop"], "dropped.txt"])
    ok["a dropped file waits"] = alice.wait(lambda: waiting(alice).filter(has_text="dropped.txt").count() == 1 and alice.f.locator("[data-testid=drop-here]").count() == 0, 10)
    clear(alice)
    choose(alice, *[file(f"n{i}.txt", b"x") for i in range(11)])
    ok["ten files at most"] = alice.wait(lambda: waiting(alice).count() == 10, 10) and toast(alice, "A message holds at most 10 files.")
    clear(alice)
    choose(alice, file("huge.bin", bytes(26 * 1024 * 1024), "application/octet-stream"))
    ok["a file too big is refused at once"] = toast(alice, re.compile("huge.bin is bigger than 25 MB")) and waiting(alice).count() == 0

    # Earlier runs left their own: the new one is one more.
    bob.page.wait_for_timeout(1000)
    earlier = bob.f.locator("[data-message] [data-file='big.bin']").count()
    choose(alice, file("big.bin", BIG, "application/octet-stream"))
    alice.box().press("Enter")
    ok["a message of a file alone is sent"] = bob.wait(lambda: bob.f.locator("[data-message] [data-file='big.bin']").count() > earlier, 90)
    with bob.page.expect_download(timeout=60000) as got: button(bob.f, "Download big.bin").last.click()
    ok["and arrives whole"] = open(got.value.path(), "rb").read() == BIG

    own = alice.messages(f"files {MARK}")
    own.locator("[data-file='notes.txt']").hover()
    button(own, "Remove notes.txt").click()
    sure = alice.page.get_by_role("button", name="Remove", exact=True)
    alice.wait(lambda: sure.count() == 1, 10); sure.click()
    ok["the writer removes a file, for everyone"] = bob.wait(lambda: mine.locator("[data-file]").count() == 3, 20)

    alice.box().fill(f"look https://example.com {MARK}")
    ok["a link is previewed while writing"] = alice.wait(lambda: alice.f.locator("section [data-testid=composer] [data-testid=link-card]").filter(has_text="Example Domain").count() == 1, 30)
    alice.page.screenshot(path="/out/files-link-writing.png")
    alice.box().press("Enter")
    linked = bob.messages(f"https://example.com {MARK}")
    ok["and goes with the message"] = bob.wait(lambda: linked.locator("[data-testid=link-card]").filter(has_text="Example Domain").count() == 1, 20)
    bob.page.wait_for_timeout(800); bob.page.screenshot(path="/out/files-link.png")
    sent = alice.messages(f"https://example.com {MARK}")
    sent.locator("[data-testid=link-card]").hover()
    button(sent, "Remove preview").click()
    ok["the writer takes the preview off"] = bob.wait(lambda: linked.locator("[data-testid=link-card]").count() == 0, 20)

    # Video needs a browser with H.264: Chrome.
    films = p.chromium.launch(channel="chrome")
    carol = Person(films, "bob")
    carol.open("general")
    choose(alice, file("clip.mp4", open("/out/clip.mp4", "rb").read(), "video/mp4"))
    alice.box().fill(f"film {MARK}"); alice.box().press("Enter")
    film = carol.messages(f"film {MARK}")
    ok["a video arrives and is prepared"] = carol.wait(lambda: button(film, "Play clip.mp4").count() == 1, 120)
    ok["with a still from it"] = carol.wait(lambda: loaded(film.locator("img")), 30)
    button(film, "Play clip.mp4").click()
    player = film.locator("[data-testid=player]")
    ok["it plays, streamed through the proxy"] = carol.wait(lambda: player.get_attribute("data-way") == "stream" and player.locator("video").evaluate("v => v.currentTime > 1 && v.videoWidth > 0"), 60)
    carol.page.screenshot(path="/out/files-video.png")

    phone = Person(browser, "bob", size=(390, 844), phone=True)
    phone.open("general")
    small = phone.messages(f"files {MARK}")
    ok["phone: pictures fit"] = phone.wait(lambda: small.count() == 1 and loaded(small.locator("img")), 30) and phone.f.evaluate("() => document.documentElement.scrollWidth <= window.innerWidth + 1")
    small.scroll_into_view_if_needed(); phone.page.wait_for_timeout(1200); phone.page.screenshot(path="/out/files-phone.png")
    button(small, f"Open {WHAT}").tap()
    ok["phone: the viewer fills the app"] = phone.wait(lambda: loaded(viewer(phone).locator("img")), 20)
    phone.page.wait_for_timeout(800); phone.page.screenshot(path="/out/files-phone-viewer.png")
    dark = Person(browser, "alice", scheme="dark")
    dark.open("general"); dark.wait(lambda: loaded(dark.messages(f"files {MARK}").locator("img")), 30)
    dark.messages(f"files {MARK}").scroll_into_view_if_needed(); dark.page.wait_for_timeout(1500); dark.page.screenshot(path="/out/files-dark.png")
    films.close(); browser.close()

finish()
