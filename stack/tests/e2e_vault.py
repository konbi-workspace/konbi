"""The Vault app against the real services (bulwark-vault SPEC M0, proofs 1 to 4 and 6), as
alice, who must have no vault yet: create, add a login and a folder, lock, a wrong password,
reload, edit, Trash, delete; the vault stays open across a change of app; and nothing
readable leaves the browser. The password is made up per run and never printed; remove the
account afterwards (see the README). Screenshots into /out."""
import re, secrets, sys, urllib.parse
from playwright.sync_api import sync_playwright
sys.path.insert(0, "/tests")
from e2e_plugin import sign_in, D
from e2e_page import page_frame

ok, bodies, errors = {}, [], []
MASTER = "vault check " + secrets.token_urlsafe(15)
SECRET, NAME, USER, NOTE = "pw-" + secrets.token_urlsafe(12), "Check login " + secrets.token_hex(4), "user-" + secrets.token_hex(4), "note-" + secrets.token_hex(6)
FOLDER = "Check folder " + secrets.token_hex(4)

def until(page, fn, seconds=30):
    for _ in range(seconds * 4):
        try:
            if fn(): return True
        except Exception: pass
        page.wait_for_timeout(250)
    return False

def row(f, name): return f.get_by_test_id("vault-list").get_by_role("listitem").filter(has_text=name)

def unlock(page, f, password=MASTER):
    f.get_by_test_id("master-password").fill(password); f.get_by_role("button", name="Unlock").click()

def open_page(page, needle):
    page.goto(f"https://mail.{D}/en/apps/vault", wait_until="load")
    f = page_frame(page, needle, 40)
    assert f, f"the Vault page didn't show {needle!r}"
    return f

with sync_playwright() as p:
    browser = p.chromium.launch()
    context = browser.new_context(viewport={"width": 1400, "height": 900})
    page = context.new_page()
    page.on("request", lambda r: bodies.append((r.url, r.post_data or "")))
    page.on("console", lambda m: errors.append(m.text[:300]) if m.type == "error" else None)
    sign_in(page); page.wait_for_timeout(2000)
    f = open_page(page, "Create your vault")
    page.screenshot(path="/out/vault-real-1-create.png")
    f.get_by_test_id("new-password").fill(MASTER); f.get_by_test_id("new-password-again").fill(MASTER)
    ok["needs the warning ticked"] = f.get_by_role("button", name="Create vault").is_disabled()
    f.get_by_role("checkbox").click(); f.get_by_role("button", name="Create vault").click()
    f.get_by_test_id("vault-open").wait_for(timeout=45000)
    ok["created and open"] = True
    pane = f.get_by_test_id("vault-pane")
    f.get_by_role("button", name="New folder").click(); f.get_by_test_id("new-folder").fill(FOLDER); f.get_by_test_id("new-folder").press("Enter")
    ok["folder"] = until(page, lambda: f.get_by_role("navigation").get_by_text(FOLDER).count() == 1)
    f.get_by_test_id("new-menu").get_by_role("button").first.click(); f.get_by_test_id("menu-login").click()
    pane.get_by_test_id("edit-name").fill(NAME); pane.get_by_test_id("edit-username").fill(USER)
    pane.get_by_test_id("edit-password").fill(SECRET); pane.get_by_test_id("edit-uri").fill("https://example.org"); pane.get_by_test_id("edit-notes").fill(NOTE)
    pane.get_by_test_id("edit-folder").select_option(label=FOLDER)
    pane.get_by_role("button", name="Save").click()
    ok["login saved"] = until(page, lambda: row(f, NAME).count() == 1 and pane.get_by_test_id("item-username").count() == 1)
    page.screenshot(path="/out/vault-real-2-item.png")

    # Another app and back, within the page: the vault stays open.
    page.get_by_role("link", name=re.compile("^Calendar")).or_(page.get_by_role("button", name=re.compile("^Calendar"))).first.click(); page.wait_for_timeout(2500)
    page.get_by_role("link", name=re.compile("^Vault")).or_(page.get_by_role("button", name=re.compile("^Vault"))).first.click(); page.wait_for_timeout(1500)
    f = page_frame(page, "All items", 10) or page_frame(page, "Your vault is locked", 10)
    ok["still open after another app"] = bool(f) and f.get_by_test_id("vault-open").count() == 1
    if not ok["still open after another app"]: unlock(page, f); f.get_by_test_id("vault-open").wait_for(timeout=30000)
    pane = f.get_by_test_id("vault-pane")

    f.get_by_test_id("nav-lock").click()
    ok["locks"] = until(page, lambda: f.get_by_test_id("master-password").count() == 1 and NAME not in f.inner_text("body"))
    unlock(page, f, MASTER + " no")
    ok["wrong password"] = until(page, lambda: "doesn't open this vault" in f.inner_text("body"))
    page.screenshot(path="/out/vault-real-3-wrong.png")
    unlock(page, f)
    ok["unlocks"] = until(page, lambda: row(f, NAME).count() == 1)
    f = open_page(page, "Your vault is locked")                      # a full reload
    ok["reload locks"] = NAME not in f.inner_text("body")
    unlock(page, f); f.get_by_test_id("vault-open").wait_for(timeout=30000)
    pane = f.get_by_test_id("vault-pane")
    row(f, NAME).click(); pane.get_by_role("button", name="Show Password").click()
    ok["comes back as written"] = until(page, lambda: SECRET in pane.inner_text().replace("\n", "") and NOTE in pane.inner_text() and USER in pane.inner_text(), 10)
    ok["still in its folder"] = FOLDER in pane.inner_text()
    pane.get_by_role("button", name="Edit").click(); pane.get_by_test_id("edit-name").fill(NAME + " edited"); pane.get_by_role("button", name="Save").click()
    ok["edited"] = until(page, lambda: row(f, NAME + " edited").count() == 1)
    pane.get_by_role("button", name="Move to Trash").click()
    ok["trashed"] = until(page, lambda: row(f, NAME).count() == 0)
    f.get_by_test_id("nav-trash").click(); row(f, NAME).click(); pane.get_by_role("button", name="Restore").click()
    ok["restored"] = until(page, lambda: row(f, NAME).count() == 0)
    f.get_by_test_id("nav-all").click(); row(f, NAME).click(); pane.get_by_role("button", name="Move to Trash").click(); page.wait_for_timeout(2500)
    f.get_by_test_id("nav-trash").click(); row(f, NAME).click(); pane.get_by_role("button", name="Delete forever").click()
    f.get_by_test_id("confirm").get_by_role("button", name="Delete forever").click()
    ok["deleted forever"] = until(page, lambda: row(f, NAME).count() == 0)

    sent = " ".join(urllib.parse.unquote_plus(url + " " + body) for url, body in bodies)
    ok["nothing readable sent"] = len(sent) > 1000 and not any(s in sent for s in (MASTER, SECRET, NAME, USER, NOTE, FOLDER))
    browser.close()
for e in [e for e in errors if "vault" in e.lower()][:5]: print("console:", e.replace(MASTER, "…"))
print(ok); print("vault e2e ok:", len(ok) == 16 and all(ok.values()))
sys.exit(0 if len(ok) == 16 and all(ok.values()) else 1)
