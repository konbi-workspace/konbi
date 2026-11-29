"""Vault, every screen in another language (bulwark-vault SPEC M5): French or German, named in
/out/language, with the plugin's manifest in /out. On each screen: no English string of the
plugin, no bare string name, and nothing wider than a phone. alice and bob must have no
vault and alice must be VAULT_OWNER:
  out=$(mktemp -d); echo fr > "$out/language"; chmod 755 "$out"
  sh tests/run_vault_shared.sh "$out" e2e_vault_tour.py          # Name the language: fr or de"""
import json, re, secrets, sys
from playwright.sync_api import sync_playwright
sys.path.insert(0, "/tests")
from e2e_plugin import D
from e2e_page import page_frame
from vault_browser import Person, until, report

LANG = open("/out/language").read().strip()
LOCALES = json.load(open("/out/manifest.json"))["locales"]
EN, OWN = LOCALES["en"], LOCALES[LANG]
spaces = lambda s: " ".join(s.split())
# English sentences that this language words differently: none may be on screen.
FOREIGN = {spaces(v) for k, v in EN.items() if "{" not in v and len(v) >= 6} - {spaces(v) for v in OWN.values()}
def t(key, **vars):
    out = OWN[key]
    for name, value in vars.items(): out = out.replace("{%s}" % name, str(value))
    return out

TEXTS = """() => { const out = document.body.innerText.split('\\n');
  for (const e of document.querySelectorAll('[aria-label],[title],[placeholder]')) for (const a of ['aria-label','title','placeholder']) if (e.getAttribute(a)) out.push(e.getAttribute(a));
  for (const o of document.querySelectorAll('option')) out.push(o.textContent);
  return out; }"""
WIDE = """() => [...document.querySelectorAll('button,input,select,label,span,p,h1,h2,h3,div')].filter((e) => { const r = e.getBoundingClientRect();
  if (!r.width || r.right <= innerWidth + 1) return false;
  for (let up = e.parentElement; up; up = up.parentElement) if (['auto','hidden','scroll'].includes(getComputedStyle(up).overflowX) && up.getBoundingClientRect().right <= innerWidth + 1) return false;
  return true; }).map((e) => (e.innerText || e.tagName).slice(0, 60)).slice(0, 4)"""

ok, errors, found = {}, [], []
SECRET = "pw-" + secrets.token_urlsafe(14)

with sync_playwright() as p:
    browser = p.chromium.launch()
    alice = Person(browser, "alice", errors=errors); bob = Person(browser, "bob", errors=errors)
    count = [0]

    def look(name, who=None, phone=True):
        who = who or alice; page, f = who.page, who.f
        count[0] += 1; page.wait_for_timeout(700)
        texts = [spaces(x) for x in f.evaluate(TEXTS)]
        english = sorted({x for x in texts if x in FOREIGN})
        bare = sorted({x for x in texts if x in EN})
        page.screenshot(path=f"/out/{LANG}-{count[0]:02d}-{name}.png", full_page=True)
        wide = []
        if phone:
            page.set_viewport_size({"width": 400, "height": 850}); page.wait_for_timeout(1000)
            wide = f.evaluate(WIDE)
            page.screenshot(path=f"/out/{LANG}-{count[0]:02d}-{name}-phone.png")
            page.set_viewport_size({"width": 1400, "height": 900}); page.wait_for_timeout(800)
        ok[name] = not (english or bare or wide)
        if not ok[name]: found.append((name, {"english": english, "bare": bare, "wider than the phone": wide}))

    def about_bob(scope, key): return scope.get_by_role("button", name=re.compile(re.escape(OWN[key]).replace(re.escape("{name}"), "Bob.*"))).first
    def button(scope, key, exact=True, **vars): return scope.get_by_role("button", name=t(key, **vars), exact=exact)
    def create(who):
        f = who.open(t("create.title"), f"/{LANG}/apps/vault")
        if who is alice: look("create", who)
        f = who.f
        f.get_by_test_id("new-password").fill(who.master); f.get_by_test_id("new-password-again").fill(who.master)
        f.get_by_role("checkbox").click(); button(f, "create.submit").click()
        f.get_by_test_id("vault-open").wait_for(timeout=45000); who.page.wait_for_timeout(800)
        return f
    def unlock(who):
        f = who.f; f.get_by_test_id("master-password").fill(who.master); button(f, "locked.unlock").click()
        f.get_by_test_id("vault-open").wait_for(timeout=45000); who.page.wait_for_timeout(800)
    def again(who): who.f.get_by_test_id("nav-lock").click(); unlock(who)

    a = create(alice); b = create(bob)
    look("empty")
    for kind in ("card", "identity", "note"):
        alice.nav("all"); alice.new(kind); look(f"new-{kind}"); a.get_by_test_id("vault-pane").get_by_role("button", name=t("common.cancel")).first.click()
    alice.nav("all"); alice.new("login"); pane = alice.pane()
    pane.get_by_role("button", name=t("generator.open")).click(); look("new-login-generator")
    pane.get_by_test_id("edit-name").fill("Tour login"); pane.get_by_test_id("edit-username").fill("tour"); pane.get_by_test_id("edit-password").fill("abc12345")
    pane.get_by_test_id("edit-uri").fill("https://tour.example.org"); button(pane, "common.save").click()
    until(alice.page, lambda: alice.row("Tour login").count() == 1 and pane.get_by_test_id("item-edit").count() == 0)
    button(pane, "item.edit").click(); pane.get_by_test_id("edit-password").fill(SECRET); button(pane, "common.save").click()
    until(alice.page, lambda: pane.get_by_test_id("item-edit").count() == 0); look("item")
    a.get_by_test_id("file-input").set_input_files({"name": "tour.txt", "mimeType": "text/plain", "buffer": b"tour " * 100})
    until(alice.page, lambda: "tour.txt" in a.get_by_test_id("item-files").inner_text(), 40)
    button(pane, "history.title", count=1).click(); look("item-files-history")
    a.get_by_test_id("item-files").get_by_role("button", name=t("files.removeNamed", name="tour.txt")).click(); look("file-remove")
    alice.nav("all"); button(a, "folder.new").click(); a.get_by_role("textbox", name=t("folder.name")).fill("Tour folder"); alice.page.keyboard.press("Enter")
    a.get_by_text("Tour folder").first.wait_for(timeout=20000); a.get_by_text("Tour folder").first.click()
    a.get_by_test_id("folder-menu").get_by_role("button").first.click(); a.get_by_test_id("menu-delete").click(); look("folder-delete")
    alice.nav("all"); alice.new("note"); alice.pane().get_by_test_id("edit-name").fill("Tour note"); button(alice.pane(), "common.save").click()
    until(alice.page, lambda: alice.row("Tour note").count() == 1 and alice.pane().get_by_test_id("item-edit").count() == 0)
    button(alice.pane(), "item.trash").click(); alice.page.wait_for_timeout(1500)
    alice.nav("trash"); alice.row("Tour note").click(); button(alice.pane(), "item.deleteForever").click(); look("trash-item")

    alice.nav("tools")
    a.get_by_test_id("import-input").set_input_files({"name": "p.csv", "mimeType": "text/csv", "buffer": b"name,url,username,password,note\nOne,https://one.example,u,abc12345,\nTwo,https://two.example,u,abc12345,\n"})
    a.get_by_test_id("tool-import").get_by_role("button", name=t("import.run", count=2)).wait_for(timeout=15000)
    look("tools")
    a.get_by_test_id("tool-import").get_by_role("button", name=t("import.run", count=2)).click()
    button(a.get_by_test_id("tool-check"), "check.show").click(); look("imported-and-checked")
    alice.nav("account"); a.get_by_test_id("account-step").wait_for(timeout=20000); look("account")
    step = a.get_by_test_id("account-step"); button(step, "step.turnOn").click()
    a.get_by_test_id("step-master").fill(alice.master); button(step, "step.next").click(); a.get_by_test_id("step-key").wait_for(timeout=30000); look("two-step-key")
    delete = a.get_by_test_id("tool-delete"); button(delete, "delete.open").click(); look("delete")
    alice.nav("trash"); look("trash")

    alice.nav("setup"); a.get_by_test_id("setup-name").fill("Tour shared"); a.get_by_test_id("setup-collection").fill("Tour team"); look("shared-setup")
    shared = a.get_by_test_id("vault-shared"); button(shared, "setup.run").click()
    a.get_by_test_id("shared-members").wait_for(timeout=45000); look("shared-manage-new")
    a.get_by_test_id("add-person").select_option("bob@konbi.test"); alice.page.wait_for_timeout(500); look("shared-add")
    button(a.get_by_test_id("shared-add"), "add.run").click()
    member = a.locator('[data-testid="member"][data-email="bob@konbi.test"]'); member.wait_for(timeout=20000)
    again(bob); b.locator('[data-testid^="nav-waiting:"]').click(); b.get_by_test_id("phrase").wait_for(timeout=20000); look("shared-waiting", bob)
    button(member, "member.confirm").click(); a.get_by_test_id("confirm-member").wait_for(timeout=20000); look("shared-confirm")
    button(a, "confirm.run").click()
    until(alice.page, lambda: t("member.waiting") not in member.inner_text())

    alice.nav("all"); alice.row("Tour login").click(); pane = alice.pane()
    button(pane, "move.open").click(); a.get_by_test_id("move-item").get_by_role("checkbox", name="Tour team").click(); look("shared-move")
    button(a.get_by_test_id("move-item"), "move.run").click()
    until(alice.page, lambda: pane.get_by_role("button", name=t("shared.change")).count() == 1); look("shared-item")
    def manage(): alice.nav("all"); a.get_by_test_id("nav-manage").get_by_role("button").click(); a.get_by_test_id("shared-members").wait_for(timeout=30000)
    manage(); about_bob(member, "member.access").click()
    access = a.get_by_test_id("access"); access.get_by_role("switch").click(); access.get_by_role("radiogroup", name="Tour team").get_by_role("radio", name=t("role.read"), exact=True).click(); look("shared-access")
    button(member, "common.save").click(); until(alice.page, lambda: t("role.member") in member.inner_text())
    again(bob); bob.nav("all"); bob.row("Tour login").click(); look("shared-reader", bob)
    about_bob(member, "member.remove").click(); look("shared-remove")
    button(a.get_by_test_id("remove-member"), "remove.run").click(); a.get_by_test_id("removed").wait_for(timeout=20000); look("shared-removed")
    button(a.get_by_test_id("shared-delete"), "sharedDelete.open").click(); look("shared-delete")

    alice.page.goto(f"https://mail.{D}/{LANG}/settings/plugin%3Avault", wait_until="load")
    alice.f = page_frame(alice.page, t("settings.lock"), 40); assert alice.f, "no Vault settings"
    look("settings", phone=False)
    alice.open(t("locked.title"), f"/{LANG}/apps/vault"); look("locked")
    browser.close()
for name, what in found: print("on", name, what)
for e in [e for e in errors if "vault" in e.lower()][:5]: print("console:", e[:200])
print("screens:", count[0])
sys.exit(report(ok, 31, f"vault tour {LANG} e2e"))
