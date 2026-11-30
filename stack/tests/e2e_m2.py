"""Browser check of bulwark-sftpgo M2 (run after e2e_plugin.py connected alice):
compose a mail, Attach > From SFTPGo > hello.txt, send it to alice; open it,
Save to SFTPGo on the attachment and Save message to SFTPGo; check the files
landed via WebDAV."""
import os, re, sys, time, base64, urllib.request
from playwright.sync_api import sync_playwright
sys.path.insert(0, os.path.dirname(__file__))
from e2e_plugin import sign_in, D, USER, PW

STEP = os.environ.get("E2E_STEP", "all")
SUBJECT = f"m2 check {int(time.time())}"

def shot(page, name): page.screenshot(path=f"/out/m2-{name}.png")

def dav(path, method="GET"):
    r = urllib.request.Request(f"https://dav.{D}{path}", method=method,
        headers={"Authorization": "Basic " + base64.b64encode(f"{USER}:{PW}".encode()).decode()})
    try: return urllib.request.urlopen(r).status
    except urllib.error.HTTPError as e: return e.code

def dialog_frame(page):
    """The plugin dialog's frame, once it shows a folder listing."""
    for f in page.frames:
        if "frame=slot" not in f.url: continue
        try:
            if re.search("Tick the files|Choose a folder", f.inner_text("body", timeout=500)): return f
        except Exception: pass
    return None

def button(page, f, name):
    """Dialog buttons may sit in the host's footer or in the frame."""
    for scope in (f, page.get_by_role("dialog")):
        loc = scope.get_by_role("button", name=name)
        if loc.count(): return loc.first
    raise SystemExit(f"no button {name}")

def wait_frame(page, t=15):
    for _ in range(t * 2):
        f = dialog_frame(page)
        if f: return f
        page.wait_for_timeout(500)
    return None

def main():
    with sync_playwright() as p:
        b = p.chromium.launch(); ctx = b.new_context(viewport={"width": 1400, "height": 950}); page = ctx.new_page()
        for n in range(2, 6): dav(f"/hello%20({n}).txt", "DELETE")   # leftovers of earlier runs
        sign_in(page); page.wait_for_timeout(2000)
        # --- F2: attach from SFTPGo
        page.get_by_role("button", name=re.compile("^Compose")).first.click(); page.wait_for_timeout(2500)
        shot(page, "1-compose")
        page.get_by_role("button", name=re.compile("^Attach")).last.click(); page.wait_for_timeout(1000)
        shot(page, "2-attach-menu")
        page.get_by_text("From Drive").first.click()
        f = wait_frame(page); shot(page, "3-picker")
        if not f: sys.exit("picker missing")
        print("picker:", " | ".join(l for l in f.inner_text("body").split("\n") if l.strip())[:200])
        f.get_by_text("hello.txt", exact=True).first.click(); page.wait_for_timeout(500)
        button(page, f, "Attach copies").click()
        page.wait_for_timeout(5000); shot(page, "4-attached")
        attached = page.locator("text=hello.txt").count() > 0
        print("attached in composer:", attached)
        if not attached: sys.exit(1)
        # send to self
        page.get_by_placeholder("Recipient email addresses").fill(f"{USER}@konbi.test"); page.keyboard.press("Enter")
        page.get_by_placeholder("Subject", exact=True).fill(SUBJECT)
        page.get_by_role("button", name=re.compile("^Send$", re.I)).first.click(); page.wait_for_timeout(6000)
        shot(page, "5-sent")
        # --- F4: open it, save the attachment and the message
        page.goto(f"https://mail.{D}/en/mail/inbox", wait_until="load"); page.wait_for_timeout(5000)
        page.get_by_text(SUBJECT).first.click(); page.wait_for_timeout(1000); page.wait_for_timeout(4000); shot(page, "6-open")
        page.get_by_test_id("attachment").last.hover()   # 1.22: a tile's other actions show on hover
        page.get_by_role("button", name="More actions", exact=True).last.click(); page.wait_for_timeout(800)
        shot(page, "7-att-menu")
        page.get_by_text("Save to Drive").first.click()
        f = wait_frame(page); shot(page, "8-save")
        if not f: sys.exit("save dialog missing")
        button(page, f, "Save here").click(); page.wait_for_timeout(5000)
        shot(page, "9-saved")
        btn = page.locator('[data-plugin-action-key="sftpgo:save-message"]:visible')
        if btn.count(): btn.first.click()
        else:                                    # in the toolbar's overflow menu
            page.locator("[data-overflow-item]").first.locator("xpath=ancestor::*[.//button[@aria-haspopup]][1]//button[@aria-haspopup]").last.click()
            page.wait_for_timeout(800); shot(page, "9b-overflow")
            page.get_by_text("Save message to Drive").last.click()
        f = wait_frame(page)
        if not f: sys.exit("save-message dialog missing")
        button(page, f, "Save here").click(); page.wait_for_timeout(5000)
        shot(page, "10-saved-msg")
        a = dav("/hello%20(2).txt"); m = dav("/" + urllib.parse.quote(SUBJECT) + ".eml")
        print("attachment saved:", a, "| message saved:", m)
        ok = a == 200 and m == 200
        for path in ("/hello%20(2).txt", "/" + urllib.parse.quote(SUBJECT) + ".eml"): dav(path, "DELETE")
        print("m2 ok:", ok)
        b.close(); sys.exit(0 if ok else 1)

if __name__ == "__main__":
    main()
