"""The 15-minute lock (bulwark-vault SPEC M0, proof 4), as alice, who must have no vault yet.
The browser's clock is moved forward instead of waiting: use counts, an untouched vault
locks, and time in another app counts both ways. Remove the account afterwards (see the
README). Screenshots into /out."""
import re, secrets, sys
from playwright.sync_api import sync_playwright
sys.path.insert(0, "/tests")
from e2e_plugin import sign_in, D
from e2e_page import page_frame

ok = {}
MASTER = "vault check " + secrets.token_urlsafe(15)
IDLE = "Locked after 15 minutes without use"

def until(page, fn, seconds=20):
    for _ in range(seconds * 4):
        try:
            if fn(): return True
        except Exception: pass
        page.wait_for_timeout(250)
    return False

def is_open(f): return f.get_by_test_id("vault-open").count() == 1 and f.get_by_test_id("master-password").count() == 0
def is_locked(f): return f.get_by_test_id("master-password").count() == 1 and IDLE in f.inner_text("body")

def app(page, name):
    page.get_by_role("link", name=re.compile("^" + name)).or_(page.get_by_role("button", name=re.compile("^" + name))).first.click()
    page.wait_for_timeout(2500)

def unlock(page, f):
    f.get_by_test_id("master-password").fill(MASTER); f.get_by_role("button", name="Unlock").click()
    f.get_by_test_id("vault-open").wait_for(timeout=30000); page.wait_for_timeout(1000)

with sync_playwright() as p:
    browser = p.chromium.launch()
    context = browser.new_context(viewport={"width": 1400, "height": 900})
    context.clock.install()                        # every frame's clock, still running on its own
    page = context.new_page()
    sign_in(page); page.wait_for_timeout(2000)
    page.goto(f"https://mail.{D}/en/apps/vault", wait_until="load")
    f = page_frame(page, "Create your vault", 40)
    assert f, "no create screen: does alice have a vault already?"
    f.get_by_test_id("new-password").fill(MASTER); f.get_by_test_id("new-password-again").fill(MASTER)
    f.get_by_role("checkbox").click(); f.get_by_role("button", name="Create vault").click()
    f.get_by_test_id("vault-open").wait_for(timeout=45000); page.wait_for_timeout(1500)
    def skip(minutes):
        before = f.evaluate("Date.now()")
        context.clock.fast_forward(f"{minutes:02d}:00"); page.wait_for_timeout(1500)
        assert f.evaluate("Date.now()") - before >= minutes * 60000, "the page's clock didn't move"

    skip(14)
    ok["open after 14 minutes"] = is_open(f)
    f.get_by_test_id("nav-all").click(); page.wait_for_timeout(500)      # use
    skip(14)
    ok["use starts the 15 minutes again"] = is_open(f)
    skip(2)
    ok["locks 16 minutes after the last use"] = until(page, lambda: is_locked(f))
    page.screenshot(path="/out/vault-lock-1-idle.png")

    unlock(page, f)
    app(page, "Calendar"); skip(5); app(page, "Vault")
    ok["5 minutes in another app: still open"] = is_open(f)
    app(page, "Calendar"); skip(16)
    ok["locks while out of sight"] = until(page, lambda: f.get_by_test_id("vault-open").count() == 0)
    app(page, "Vault")
    ok["16 minutes in another app: locked on return"] = until(page, lambda: is_locked(f))
    page.screenshot(path="/out/vault-lock-2-return.png")
    unlock(page, f)
    ok["unlocks again"] = is_open(f)
    browser.close()
print(ok); print("vault lock e2e ok:", len(ok) == 7 and all(ok.values()))
sys.exit(0 if len(ok) == 7 and all(ok.values()) else 1)
