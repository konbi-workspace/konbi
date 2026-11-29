"""Vault, the account (bulwark-vault SPEC M5), as alice, who must have no vault yet: a new
master password, two-step sign-in with codes and the recovery code, and the screens in
French and German. Delete the account afterwards (see the README). Screenshots into /out."""
import base64, hashlib, hmac, json, secrets, struct, sys, time
from playwright.sync_api import sync_playwright
sys.path.insert(0, "/tests")
from vault_browser import Person, until, report

def totp(key, step):
    mac = hmac.new(base64.b32decode(key), struct.pack(">Q", step), hashlib.sha1).digest()
    at = mac[-1] & 15
    return f"{(struct.unpack('>I', mac[at:at + 4])[0] & 0x7fffffff) % 10 ** 6:06d}"

def early():
    """Early in a 30-second window, so that the codes before and after are still taken."""
    while time.time() % 30 > 6: time.sleep(0.5)
    return int(time.time() // 30)

ok, errors = {}, []
NEW = "changed " + secrets.token_urlsafe(15)

with sync_playwright() as p:
    browser = p.chromium.launch()
    alice = Person(browser, "alice", errors=errors); page = alice.page
    f = alice.create(); first = alice.master
    alice.add_login("Account check", "someone", "pw-" + secrets.token_urlsafe(10))
    alice.nav("account")
    card = lambda name: alice.f.get_by_test_id(f"account-{name}")
    ok["the account screen"] = until(page, lambda: card("password").count() == 1 and card("step").count() == 1 and card("address").count() == 0)
    page.screenshot(path="/out/vault-account-1.png", full_page=True)

    f.get_by_test_id("password-current").fill(first + " no"); f.get_by_test_id("password-new").fill(NEW); f.get_by_test_id("password-again").fill(NEW)
    card("password").get_by_role("button", name="Change").click()
    ok["the current password is asked"] = until(page, lambda: "doesn't open this vault" in card("password").inner_text())
    f.get_by_test_id("password-current").fill(first)
    card("password").get_by_role("button", name="Change").click()
    ok["changed, and locked"] = until(page, lambda: f.get_by_test_id("vault-locked").count() == 1, 45)
    f.get_by_test_id("master-password").fill(first); f.get_by_role("button", name="Unlock").click()
    ok["the old one is refused"] = until(page, lambda: "doesn't open this vault" in f.inner_text("body"))
    alice.master = NEW; alice.unlock()
    ok["the new one opens it, items intact"] = until(page, lambda: alice.row("Account check").count() == 1)

    # An item marked to ask for the master password again, as an import brings it.
    hidden = "pw-" + secrets.token_urlsafe(12)
    export = json.dumps({"encrypted": False, "folders": [], "items": [{"type": 1, "name": "Asks again", "reprompt": 1, "login": {"username": "careful", "password": hidden, "uris": []}}]}).encode()
    alice.nav("tools"); f.get_by_test_id("import-input").set_input_files({"name": "again.json", "mimeType": "application/json", "buffer": export})
    f.get_by_test_id("tool-import").get_by_role("button", name="Import 1 item").click()
    until(page, lambda: "1 item added" in f.get_by_test_id("tool-import").inner_text())
    alice.nav("all"); alice.row("Asks again").click(); pane = alice.pane()
    ok["nothing before the password"] = until(page, lambda: f.get_by_test_id("reprompt").count() == 1 and f.get_by_test_id("item-password").count() == 0 and pane.get_by_role("button", name="Edit").count() == 0)
    page.screenshot(path="/out/vault-account-7-reprompt.png")
    f.get_by_test_id("reprompt-master").fill(NEW + " no"); pane.get_by_role("button", name="Show item").click()
    ok["a wrong one is refused"] = until(page, lambda: "doesn't open this vault" in pane.inner_text())
    f.get_by_test_id("reprompt-master").fill(NEW); pane.get_by_role("button", name="Show item").click()
    ok["then the item shows"] = until(page, lambda: f.get_by_test_id("item-password").count() == 1)

    alice.nav("account")
    card("step").get_by_role("button", name="Turn on…").click()
    f.get_by_test_id("step-master").fill(NEW); card("step").get_by_role("button", name="Continue").click()
    f.get_by_test_id("step-key").wait_for(timeout=30000)
    key = f.get_by_test_id("step-key").inner_text().replace(" ", "").strip()
    page.screenshot(path="/out/vault-account-2-key.png", full_page=True)
    step = early()
    f.get_by_test_id("step-first").fill(totp(key, step - 1)); card("step").get_by_role("button", name="Turn on", exact=True).click()
    ok["on, with a recovery code"] = until(page, lambda: f.get_by_test_id("step-recovery").count() == 1, 30)
    recovery = f.get_by_test_id("step-recovery").inner_text().split("\n")
    recovery = max((l.replace(" ", "") for l in recovery if l.strip()), key=lambda l: len(l) if l.isalnum() else 0)
    page.screenshot(path="/out/vault-account-3-recovery.png", full_page=True)
    card("step").get_by_role("button", name="I have written it down").click()
    ok["shown as on"] = until(page, lambda: "On:" in card("step").inner_text())

    f.get_by_test_id("nav-lock").click(); f.get_by_test_id("master-password").fill(NEW); f.get_by_role("button", name="Unlock").click()
    ok["unlocking asks for a code"] = until(page, lambda: f.get_by_test_id("step-code").count() == 1, 30)
    f.get_by_test_id("step-code").fill("000000"); f.get_by_role("button", name="Unlock").click()
    ok["a wrong code is said"] = until(page, lambda: "That code isn't right" in f.inner_text("body"))
    page.screenshot(path="/out/vault-account-4-code.png")
    f.get_by_test_id("step-code").fill(totp(key, step)); f.get_by_role("checkbox").click(); f.get_by_role("button", name="Unlock").click()
    ok["the code opens it"] = until(page, lambda: f.get_by_test_id("vault-open").count() == 1, 30)
    f.get_by_test_id("nav-lock").click(); alice.unlock()
    ok["a remembered browser isn't asked again"] = f.get_by_test_id("vault-open").count() == 1

    other = Person(browser, "alice", errors=errors); other.master = NEW; g = other.open("Your vault is locked")
    g.get_by_test_id("master-password").fill(NEW); g.get_by_role("button", name="Unlock").click()
    ok["another browser is asked"] = until(other.page, lambda: g.get_by_test_id("step-code").count() == 1, 30)
    g.get_by_role("button", name="Use the recovery code instead").click(); g.get_by_test_id("step-code").fill(recovery); g.get_by_role("button", name="Unlock").click()
    ok["the recovery code opens it"] = until(other.page, lambda: g.get_by_test_id("vault-open").count() == 1, 30)
    other.nav("account")
    ok["and turns two-step off"] = until(other.page, lambda: "Turn on…" in g.get_by_test_id("account-step").inner_text())
    other.context.close()

    for language, words in (("fr", ("Votre coffre est verrouillé", "Déverrouiller", "Tous les éléments", "Connexion en deux étapes", "Contrôle des mots de passe")),
                            ("de", ("Ihr Tresor ist gesperrt", "Entsperren", "Alle Einträge", "Zweistufige Anmeldung", "Passwortprüfung"))):
        if language == "de": page.wait_for_timeout(125000)      # the server slows down more than ten sign-ins close together
        page.goto(f"https://mail.{__import__('e2e_plugin').D}/{language}/apps/vault", wait_until="load")
        from e2e_page import page_frame
        g = page_frame(page, words[0], 40)
        ok[f"{language}: locked screen"] = g is not None
        if not g: continue
        g.get_by_test_id("master-password").fill(NEW); g.get_by_role("button", name=words[1], exact=True).click()
        ok[f"{language}: the open vault"] = until(page, lambda: words[2] in g.inner_text("body"), 40)
        g.get_by_test_id("nav-account").click()
        ok[f"{language}: the account"] = until(page, lambda: words[3] in g.inner_text("body"))
        page.screenshot(path=f"/out/vault-account-5-{language}.png", full_page=True)
        g.get_by_test_id("nav-tools").click()
        ok[f"{language}: the tools"] = until(page, lambda: words[4] in g.inner_text("body"))
        page.set_viewport_size({"width": 400, "height": 850}); page.wait_for_timeout(1500)
        page.screenshot(path=f"/out/vault-account-6-{language}-phone.png")
        ok[f"{language}: nothing wider than the phone"] = g.evaluate("document.documentElement.scrollWidth <= window.innerWidth + 1")
        page.set_viewport_size({"width": 1400, "height": 900}); page.wait_for_timeout(1000)

    sent = alice.sent() + other.sent()
    ok["no master password sent"] = len(sent) > 2000 and not any(x.encode() in sent for x in (first, NEW, hidden, "Account check"))
    browser.close()
for e in [e for e in errors if "vault" in e.lower()][:5]: print("console:", e[:200])
sys.exit(report(ok, 28, "vault account e2e"))
