"""Vault, two people and the settings (bulwark-vault SPEC M1 and M2): alice and bob, who
must have no vault yet, each create one and see nothing of the other's; Settings choose the
lock time and what the generator proposes. Writes the invented values to /out/markers.txt,
to look for in the server's database. Remove both accounts afterwards (see the README)."""
import re, secrets, sys
from playwright.sync_api import sync_playwright
sys.path.insert(0, "/tests")
from e2e_plugin import D
from e2e_page import page_frame
from vault_browser import Person, until, report

ok = {}
MARK = secrets.token_hex(5)
ALICE = {"name": f"Alice login {MARK}", "username": f"user-{MARK}", "password": f"pw-{secrets.token_urlsafe(12)}",
         "uri": f"https://{MARK}.example.org", "notes": f"note-{MARK}"}
BOB = f"Bob login {MARK}"
open("/out/markers.txt", "w").write("\n".join([ALICE["name"], ALICE["username"], ALICE["password"], MARK + ".example.org", ALICE["notes"], BOB]) + "\n")

with sync_playwright() as p:
    browser = p.chromium.launch()
    alice = Person(browser, "alice", clock=True)
    f = alice.create()
    alice.add_login(**ALICE)

    # Settings: a one-minute lock and passphrases.
    alice.page.goto(f"https://mail.{D}/en/settings/plugin%3Avault", wait_until="load")
    s = page_frame(alice.page, "Lock after", 40)
    assert s, "no Vault settings"
    s.get_by_test_id("settings-lock").select_option("1")
    s.get_by_role("radio", name="Words", exact=True).click(); alice.page.wait_for_timeout(1500)
    ok["settings show an example passphrase"] = bool(re.search(r"^([A-Z][a-z-]*\d?[-]){4}[A-Z][a-z-]*\d?$", s.get_by_test_id("settings-example").inner_text().strip()))
    alice.page.screenshot(path="/out/vault-two-1-settings.png")

    alice.open("Your vault is locked"); alice.unlock(); f = alice.f
    alice.new("login"); pane = alice.pane()
    pane.get_by_role("button", name="Generate a password").click()
    first = pane.get_by_test_id("generated").inner_text().strip()
    ok["the generator proposes passphrases"] = len(first.split("-")) >= 5
    alice.page.screenshot(path="/out/vault-two-2-generator.png")
    pane.get_by_role("radio", name="Characters", exact=True).click(); alice.page.wait_for_timeout(300)
    second = pane.get_by_test_id("generated").inner_text().strip()
    ok["or characters, for this once"] = len(second) == 20 and second != first
    pane.get_by_role("button", name="Use this password").click()
    ok["the proposal goes into the field"] = pane.get_by_test_id("edit-password").input_value() == second
    pane.get_by_role("button", name="Cancel").first.click()

    alice.context.clock.fast_forward("00:50"); alice.page.wait_for_timeout(1500)
    ok["still open before the minute"] = f.get_by_test_id("vault-open").count() == 1
    alice.context.clock.fast_forward("02:00")
    ok["locks after the chosen minute"] = until(alice.page, lambda: "Locked after 1 minute without use" in f.inner_text("body"))

    bob = Person(browser, "bob")
    bob.create()
    ok["bob's new vault is empty"] = bob.f.get_by_test_id("vault-list").get_by_role("listitem").count() == 0
    bob.add_login(BOB, "bob-user", "bob-" + secrets.token_urlsafe(10))
    ok["bob sees only his own"] = ALICE["name"] not in bob.f.inner_text("body") and bob.row(BOB).count() == 1
    bob.open("Your vault is locked")
    bob.f.get_by_test_id("master-password").fill(alice.master); bob.f.get_by_role("button", name="Unlock").click()
    ok["alice's password doesn't open bob's"] = until(bob.page, lambda: "doesn't open this vault" in bob.f.inner_text("body"))
    bob.unlock()

    alice.open("Your vault is locked"); alice.unlock()
    ok["alice sees only her own"] = until(alice.page, lambda: alice.row(ALICE["name"]).count() == 1) and BOB not in alice.f.inner_text("body")
    sent = alice.sent() + bob.sent()
    ok["nothing readable sent"] = len(sent) > 1000 and not any(x.encode() in sent for x in [alice.master, bob.master, BOB, *ALICE.values()])
    browser.close()
sys.exit(report(ok, 11, "vault two people e2e"))
