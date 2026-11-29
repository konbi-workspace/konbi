"""Vault, shared vaults (bulwark-vault SPEC M4), as alice and bob, who must have no vault
yet; alice must be VAULT_OWNER while it runs. Setting one up, adding bob, confirming by
phrase, moving an item in, creating in a collection, read access, what someone who left
could open, and deleting it. Run it through tests/run_vault_shared.sh, which disables
bob's account when asked to (the file /out/want-leaver). Screenshots into /out."""
import os, secrets, sys, time
from playwright.sync_api import sync_playwright
sys.path.insert(0, "/tests")
from vault_browser import Person, until, report

ok, errors = {}, []
MARK = secrets.token_hex(4)
VAULT, TEAM, OTHER = f"Check {MARK}", f"Team {MARK}", f"Direction {MARK}"
MOVED, MADE = f"Moved login {MARK}", f"Made in team {MARK}"
SECRET, SECRET2 = "pw-" + secrets.token_urlsafe(14), "pw-" + secrets.token_urlsafe(14)

with sync_playwright() as p:
    browser = p.chromium.launch()
    alice = Person(browser, "alice", errors=errors); bob = Person(browser, "bob", errors=errors)
    a = alice.create(); b = bob.create()
    page = alice.page
    def again(who):
        """Lock and unlock: what a person sees on their next visit."""
        who.f.get_by_test_id("nav-lock").click(); who.unlock()
    shared = lambda who: who.f.get_by_test_id("vault-shared")
    def manage():
        alice.nav("all"); a.get_by_test_id("nav-manage").get_by_role("button").click()
        a.get_by_test_id("shared-members").wait_for(timeout=30000); page.wait_for_timeout(600)
    def member(email): return a.locator(f'[data-testid="member"][data-email="{email}"]')

    ok["only the named person is offered a shared vault"] = a.get_by_test_id("nav-setup").count() == 1 and b.get_by_test_id("nav-setup").count() == 0
    alice.nav("setup")
    a.get_by_test_id("setup-name").fill(VAULT); a.get_by_test_id("setup-collection").fill(TEAM)
    page.screenshot(path="/out/vault-shared-1-setup.png")
    shared(alice).get_by_role("button", name="Create shared vault").click()
    ok["the shared vault is made"] = until(page, lambda: a.get_by_test_id("shared-members").count() == 1, 45)
    ok["a second owner is asked for"] = "Add a second owner first" in shared(alice).inner_text()

    a.get_by_test_id("add-person").select_option("bob@konbi.test"); page.wait_for_timeout(500)
    ok["only an owner can be added at first"] = a.get_by_test_id("shared-add").get_by_role("switch").is_disabled()
    a.get_by_test_id("shared-add").get_by_role("button", name="Add", exact=True).click()
    ok["bob waits"] = until(page, lambda: "Waiting" in member("bob@konbi.test").inner_text())

    again(bob)
    ok["bob is told he waits"] = bob.f.locator('[data-testid^="nav-waiting:"]').count() == 1
    bob.f.locator('[data-testid^="nav-waiting:"]').click()
    ok["with his phrase"] = until(bob.page, lambda: len(bob.f.get_by_test_id("phrase").inner_text().split(" - ")) >= 5)
    phrase = bob.f.get_by_test_id("phrase").inner_text().strip()
    bob.page.screenshot(path="/out/vault-shared-2-waiting.png")

    member("bob@konbi.test").get_by_role("button", name="Confirm…").click()
    ok["alice sees the same phrase"] = until(page, lambda: a.get_by_test_id("confirm-member").get_by_test_id("phrase").inner_text().strip() == phrase)
    page.screenshot(path="/out/vault-shared-3-confirm.png")
    a.get_by_role("button", name="The phrases match").click()
    ok["bob is confirmed"] = until(page, lambda: "Waiting" not in member("bob@konbi.test").inner_text() and "Add a second owner first" not in shared(alice).inner_text())

    again(bob)
    ok["bob has the vault and its collection"] = until(bob.page, lambda: VAULT in b.inner_text("body") and TEAM in b.inner_text("body") and b.get_by_test_id("nav-manage").count() == 1)

    alice.nav("all"); alice.add_login(MOVED, "moved-user", SECRET)
    alice.row(MOVED).click(); pane = alice.pane()
    pane.get_by_role("button", name="Move to a shared vault").click()
    a.get_by_test_id("move-item").get_by_role("checkbox", name=TEAM).click()
    page.screenshot(path="/out/vault-shared-4-move.png")
    a.get_by_test_id("move-item").get_by_role("button", name="Move", exact=True).click()
    ok["an item moves in"] = until(page, lambda: "Change collections" in pane.inner_text() and TEAM in a.get_by_test_id("item-sharing").inner_text())

    a.locator('[data-testid^="nav-col:"]').first.click(); page.wait_for_timeout(500)
    alice.new("login"); pane = alice.pane()
    ok["a new item in a collection is saved there"] = pane.get_by_test_id("edit-vault").input_value() != ""
    pane.get_by_test_id("edit-name").fill(MADE); pane.get_by_test_id("edit-password").fill(SECRET2); pane.get_by_role("button", name="Save").click()
    ok["and listed there"] = until(page, lambda: alice.row(MADE).count() == 1 and alice.row(MOVED).count() == 1)
    page.screenshot(path="/out/vault-shared-5-collection.png")

    again(bob); bob.nav("all"); bob.row(MOVED).click()
    bob.pane().get_by_role("button", name="Show Password").click()
    ok["bob reads it"] = until(bob.page, lambda: SECRET in bob.pane().get_by_test_id("item-password").inner_text().replace("\n", ""))

    manage()
    a.get_by_test_id("new-collection").fill(OTHER); a.get_by_test_id("shared-collections").get_by_role("button", name="Add", exact=True).click()
    ok["a second collection"] = until(page, lambda: OTHER in a.get_by_test_id("shared-collections").inner_text() and a.locator('[data-testid^="nav-col:"]').count() == 2)
    member("bob@konbi.test").get_by_role("button", name="Change Bob", exact=False).click()
    access = a.get_by_test_id("access"); access.get_by_role("switch").click()
    access.get_by_role("radiogroup", name=TEAM).get_by_role("radio", name="Read", exact=True).click()
    page.screenshot(path="/out/vault-shared-6-access.png")
    member("bob@konbi.test").get_by_role("button", name="Save").click()
    ok["bob becomes a reader"] = until(page, lambda: "Member" in member("bob@konbi.test").inner_text())
    page.screenshot(path="/out/vault-shared-7-manage.png", full_page=True)

    again(bob); bob.nav("all"); bob.row(MOVED).click(); pane = bob.pane()
    ok["a reader can't change it"] = until(bob.page, lambda: pane.get_by_role("button", name="Edit").count() == 0 and pane.get_by_role("button", name="Move to trash").count() == 0 and "read this item but not change it" in pane.inner_text())
    ok["nor manage"] = b.get_by_test_id("nav-manage").count() == 0
    bob.page.screenshot(path="/out/vault-shared-8-reader.png")

    open("/out/want-leaver", "w").write("bob@konbi.test\n")
    for _ in range(120):
        if os.path.exists("/out/leaver-done"): break
        time.sleep(0.5)
    manage()
    ok["someone who left is pointed out"] = until(page, lambda: a.get_by_test_id("leaver").count() == 1 and MOVED in a.get_by_test_id("leaver").inner_text() and "Left konbi" in member("bob@konbi.test").inner_text())
    page.screenshot(path="/out/vault-shared-9-leaver.png")
    page.set_viewport_size({"width": 400, "height": 850}); page.wait_for_timeout(1500)
    page.screenshot(path="/out/vault-shared-10-phone.png")
    page.set_viewport_size({"width": 1400, "height": 900}); page.wait_for_timeout(1500)
    member("bob@konbi.test").get_by_role("button", name="Remove Bob", exact=False).click()
    a.get_by_test_id("remove-member").get_by_role("button", name="Remove", exact=True).click()
    ok["removed, with what to change"] = until(page, lambda: member("bob@konbi.test").count() == 0 and a.get_by_test_id("removed").count() == 1 and MADE in a.get_by_test_id("removed").inner_text())

    delete = a.get_by_test_id("shared-delete")
    delete.get_by_role("button", name="Delete shared vault…").click()
    a.get_by_test_id("shared-delete-master").fill(alice.master); delete.get_by_role("checkbox").click()
    delete.get_by_role("button", name="Delete for everyone").click()
    ok["the shared vault is deleted"] = until(page, lambda: a.get_by_test_id("nav-setup").count() == 1 and alice.row(MOVED).count() == 0, 40)

    sent = alice.sent() + bob.sent()
    ok["nothing readable sent"] = len(sent) > 3000 and not any(x.encode() in sent for x in (alice.master, bob.master, SECRET, SECRET2, MOVED, MADE, TEAM, OTHER))
    browser.close()
for e in [e for e in errors if "vault" in e.lower()][:5]: print("console:", e[:200])
sys.exit(report(ok, 22, "vault shared e2e"))
