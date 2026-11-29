"""Vault, moving in (bulwark-vault SPEC M3), as alice, who must have no vault yet: import a
browser's export, the password check, a file attached, saved and removed, earlier
passwords, an export that imports back, and deleting the vault. Screenshots into /out."""
import json, re, secrets, sys
from playwright.sync_api import sync_playwright
sys.path.insert(0, "/tests")
from vault_browser import Person, until, report

ok, errors = {}, []
MARK = secrets.token_hex(4)
SHARED, WEAK = "Same-pass-" + secrets.token_urlsafe(12), "abc12345"
FILE_PASSWORD = "export file " + secrets.token_urlsafe(12)
CSV = ("name,url,username,password,note\n"
       f"Shop {MARK},https://shop.{MARK}.example,ada-{MARK},{SHARED},\"from the browser, with a comma\"\n"
       f"Mail {MARK},https://mail.{MARK}.example,ada-{MARK},{SHARED},\n"
       f"Router {MARK},http://192.0.2.1,admin,{WEAK},\n").encode()
CONTENT = f"contract {MARK}\n".encode() * 500

with sync_playwright() as p:
    browser = p.chromium.launch()
    alice = Person(browser, "alice", errors=errors); page = alice.page
    f = alice.create()
    alice.nav("tools")
    tool = lambda name: f.get_by_test_id(f"tool-{name}")
    f.get_by_test_id("import-input").set_input_files({"name": "passwords.csv", "mimeType": "text/csv", "buffer": CSV})
    ok["the import says what it found"] = until(page, lambda: "holds 3 logins" in tool("import").inner_text())
    page.screenshot(path="/out/vault-moving-1-import.png")
    tool("import").get_by_role("button", name="Import 3 items").click()
    ok["imported"] = until(page, lambda: "3 items added" in tool("import").inner_text())
    ok["the check finds weak and repeated"] = until(page, lambda: "Weak: 1. Used more than once: 2." in tool("check").inner_text())
    tool("check").get_by_role("button", name="Show them").click()
    page.screenshot(path="/out/vault-moving-2-check.png")
    tool("check").get_by_role("listitem").filter(has_text=f"Router {MARK}").first.click()
    pane = alice.pane()
    ok["a finding opens the item"] = until(page, lambda: f"Router {MARK}" in pane.get_by_test_id("pane-title").inner_text())

    alice.row(f"Shop {MARK}").click(); pane = alice.pane()
    f.get_by_test_id("file-input").set_input_files({"name": f"contract {MARK}.txt", "mimeType": "text/plain", "buffer": CONTENT})
    files = pane.get_by_test_id("item-files")
    ok["a file is attached"] = until(page, lambda: f"contract {MARK}.txt" in files.inner_text(), 40)
    with page.expect_download(timeout=40000) as got:
        files.get_by_role("button", name=f"Download contract {MARK}.txt").click()
    saved = got.value
    ok["and saved as it was"] = saved.suggested_filename == f"contract {MARK}.txt" and open(saved.path(), "rb").read() == CONTENT

    pane.get_by_role("button", name="Edit").click(); pane.get_by_test_id("edit-password").fill("Next-" + secrets.token_urlsafe(12)); pane.get_by_role("button", name="Save").click()
    ok["the earlier password is kept"] = until(page, lambda: pane.get_by_role("button", name="Earlier passwords (1)").count() == 1)
    pane.get_by_role("button", name="Earlier passwords (1)").click()
    history = pane.get_by_test_id("item-history"); history.get_by_role("button", name=re.compile("^Show Used until")).click()
    ok["and shown when asked"] = until(page, lambda: SHARED in history.inner_text().replace("\n", ""), 10)
    ok["the file survives an edit"] = f"contract {MARK}.txt" in files.inner_text()
    page.screenshot(path="/out/vault-moving-3-item.png")
    files.get_by_role("button", name=f"Remove contract {MARK}.txt").click(); files.get_by_role("button", name="Remove file").click()
    ok["the file is removed"] = until(page, lambda: f"contract {MARK}.txt" not in files.inner_text(), 20)

    alice.nav("tools")
    f.get_by_test_id("export-master").fill(alice.master + " no"); f.get_by_test_id("export-password").fill(FILE_PASSWORD); f.get_by_test_id("export-again").fill(FILE_PASSWORD)
    tool("export").get_by_role("button", name="Export").click()
    ok["export wants the master password"] = until(page, lambda: "doesn't open this vault" in tool("export").inner_text())
    f.get_by_test_id("export-master").fill(alice.master)
    with page.expect_download(timeout=60000) as got:
        tool("export").get_by_role("button", name="Export").click()
    exported = open(got.value.path(), "rb").read()
    data = json.loads(exported)
    ok["a protected file comes out"] = bool(data.get("encrypted") and data.get("passwordProtected")) and MARK.encode() not in exported
    f.get_by_test_id("import-input").set_input_files({"name": "export.json", "mimeType": "application/json", "buffer": exported})
    f.get_by_test_id("import-password").fill(FILE_PASSWORD); tool("import").get_by_role("button", name="Open", exact=True).click()
    ok["it opens with its password"] = until(page, lambda: "holds 3 logins" in tool("import").inner_text())
    tool("import").get_by_role("button", name="Import 3 items").click()
    ok["and imports back"] = until(page, lambda: "3 items added" in tool("import").inner_text())
    alice.nav("all")
    ok["twice the items"] = until(page, lambda: alice.row(MARK).count() == 6)

    page.set_viewport_size({"width": 400, "height": 850}); page.wait_for_timeout(1500)
    page.screenshot(path="/out/vault-moving-4-phone-list.png")
    f.get_by_role("button", name="Menu", exact=True).click(); alice.nav("tools")
    ok["tools on a phone"] = f.get_by_test_id("vault-tools").is_visible()
    page.screenshot(path="/out/vault-moving-5-phone-tools.png")
    page.set_viewport_size({"width": 1400, "height": 900}); page.wait_for_timeout(1500)

    alice.nav("account")
    tool("delete").get_by_role("button", name="Delete my vault…").click()
    f.get_by_test_id("delete-master").fill(alice.master + " no"); tool("delete").get_by_role("checkbox").click()
    tool("delete").get_by_role("button", name="Delete forever").click()
    ok["deleting wants the master password"] = until(page, lambda: "doesn't open this vault" in tool("delete").inner_text())
    page.screenshot(path="/out/vault-moving-6-delete.png")
    f.get_by_test_id("delete-master").fill(alice.master); tool("delete").get_by_role("button", name="Delete forever").click()
    ok["the vault is deleted"] = until(page, lambda: f.get_by_test_id("vault-create").count() == 1, 40)

    sent = alice.sent()
    ok["nothing readable sent"] = len(sent) > 2000 and not any(x.encode() in sent for x in (alice.master, SHARED, MARK, FILE_PASSWORD))
    browser.close()
for e in [e for e in errors if "vault" in e.lower()][:5]: print("console:", e[:200])
sys.exit(report(ok, 19, "vault moving in e2e"))
