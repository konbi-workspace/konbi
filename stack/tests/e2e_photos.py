"""Photos (bulwark-immich POC): the timeline fills the screen with thumbnails, scrolling
loads more, a picture opens in the viewer, the video plays. Prints timings."""
import re, sys, time
from playwright.sync_api import sync_playwright
sys.path.insert(0, "/tests")
from e2e_plugin import sign_in, D
from e2e_page import page_frame

def main():
    ok = {}
    shots = len(sys.argv) > 1
    with sync_playwright() as p:
        b = p.chromium.launch(); page = b.new_page(viewport={"width": 1400, "height": 900})
        sign_in(page); page.wait_for_timeout(1500)
        t0 = time.time()
        page.goto(f"https://mail.{D}/en/apps/photos/photos", wait_until="load")
        f = None
        for _ in range(60):
            f = page_frame(page, "Photos")
            if f and f.locator("[data-testid=photo-tile]").count(): break
            page.wait_for_timeout(250)
        first_tile = time.time() - t0
        # Wait until what's on screen has its thumbnails.
        for _ in range(120):
            vis = f.evaluate("""() => [...document.querySelectorAll('[data-testid=photo-tile]')].filter(e => { const r = e.getBoundingClientRect(); return r.bottom > 0 && r.top < innerHeight; })
                .map(e => e.dataset.loaded)""")
            if vis and all(v == "1" for v in vis): break
            page.wait_for_timeout(250)
        screen = time.time() - t0
        ok["screen filled"] = bool(vis) and all(v == "1" for v in vis)
        print(f"first tiles {first_tile:.1f}s, screen of {len(vis)} thumbnails {screen:.1f}s")
        page.screenshot(path="/out/photos-1.png") if shots else None
        # Scroll to the bottom: older months load.
        t1 = time.time()
        tiles = 0
        for _ in range(80):   # scroll like a person: a screen at a time
            f.evaluate("() => { const s = document.querySelector('[data-testid=photos-scroll]'); s.scrollTop += s.clientHeight; }")
            page.wait_for_timeout(500)
            tiles = f.locator("[data-testid=photo-tile]").count()
            if f.evaluate("() => { const s = document.querySelector('[data-testid=photos-scroll]'); return s.scrollTop + s.clientHeight >= s.scrollHeight - 2 }") and tiles > 150: break
        total = int(f.get_by_text(re.compile(r"^\d+ items$")).inner_text().split()[0])
        ok["all months"] = tiles == total
        print(f"after scrolling {time.time()-t1:.1f}s: {tiles} tiles; stats: {f.locator('[data-testid=photos-stats]').inner_text()}")
        f.evaluate("() => { document.querySelector('[data-testid=photos-scroll]').scrollTop = 0; }"); page.wait_for_timeout(500)
        # The video (newest, Nov 20) and a picture.
        f.locator("[data-testid=photo-tile]", has_text="▶").first.click()
        page.wait_for_timeout(2500)
        # Playwright's Chromium has no H.264: check the video arrived whole; play it where the codec exists.
        info = f.evaluate("""() => { const v = document.querySelector('[data-testid=photo-video]'); if (!v) return null;
            const size = Number(v.dataset.bytes);
            return { size, h264: v.canPlayType('video/mp4; codecs="avc1.42E01E"'), error: v.error && v.error.code, ready: v.readyState } }""")
        print("video:", info)
        ok["video loaded"] = bool(info) and info["size"] == 95626 and (info["ready"] >= 1 or not info["h264"])
        page.screenshot(path="/out/photos-2.png") if shots else None
        page.keyboard.press("ArrowLeft"); page.wait_for_timeout(2000)
        ok["picture opens"] = f.evaluate("() => { const i = document.querySelector('[data-testid=photo-full]'); return !!i && i.naturalWidth > 300 }")
        page.screenshot(path="/out/photos-3.png") if shots else None
        page.keyboard.press("Escape"); page.wait_for_timeout(400)
        ok["viewer closes"] = f.locator("[data-testid=photo-viewer]").count() == 0
        b.close()
    print(ok)
    print("photos ok:", all(ok.values()))

if __name__ == "__main__":
    main()
