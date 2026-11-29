"""The Vault screens on invented data (bulwark-vault preview build, SPEC M0 proof 6): lock
screen, list and item, one-time code, edit and generator, search, Trash, lock; light, dark
and phone. Takes screenshots into /out. Needs `bulwark-vault-preview.zip` installed;
nothing is saved anywhere."""
import re, sys
from playwright.sync_api import sync_playwright
sys.path.insert(0, "/tests")
from e2e_plugin import sign_in, D
from e2e_page import page_frame

ok, errors = {}, []

def vault(browser, scheme="light", size=(1400, 900), phone=False):
    context = browser.new_context(viewport={"width": size[0], "height": size[1]}, color_scheme=scheme, has_touch=phone, is_mobile=phone)
    page = context.new_page()
    page.on("console", lambda m: errors.append(m.text[:200]) if m.type == "error" and "vault" in m.text.lower() else None)
    sign_in(page); page.wait_for_timeout(1500)
    page.goto(f"https://mail.{D}/en/apps/vault", wait_until="load")
    f = page_frame(page, "Your vault is locked", 40)
    assert f, "the Vault page didn't open"
    return page, f

def unlock(page, f):
    f.get_by_test_id("master-password").fill("anything at all"); f.get_by_role("button", name="Unlock").click()
    f.get_by_test_id("vault-open").wait_for(timeout=15000); page.wait_for_timeout(500)

def row(f, name): return f.get_by_test_id("vault-list").get_by_role("listitem").filter(has_text=name)

with sync_playwright() as p:
    browser = p.chromium.launch()
    page, f = vault(browser)
    ok["says it is a preview"] = f.get_by_test_id("sample-banner").count() == 1
    page.screenshot(path="/out/vault-1-locked.png")
    ok["nothing behind the lock"] = "Town planning portal" not in f.inner_text("body")
    unlock(page, f)
    ok["list"] = row(f, "Town planning portal").count() == 1 and row(f, "Old file server").count() == 0
    page.screenshot(path="/out/vault-2-list.png")
    row(f, "Town planning portal").click(); page.wait_for_timeout(1500)
    pane = f.get_by_test_id("vault-pane")
    ok["password hidden"] = "Vn4$tR8" not in pane.inner_text()
    ok["one-time code"] = bool(re.search(r"\d{3} \d{3}", pane.get_by_test_id("item-code").inner_text()))
    page.screenshot(path="/out/vault-3-item.png")
    pane.get_by_role("button", name="Show Password").click(); page.wait_for_timeout(300)
    ok["password shown on request"] = "Vn4$tR8" in pane.inner_text().replace("\n", "")
    pane.get_by_role("button", name="Edit").click(); pane.get_by_test_id("item-edit").wait_for()
    pane.get_by_role("button", name="Generate a password").click(); page.wait_for_timeout(400)
    page.screenshot(path="/out/vault-4-edit.png")
    made = pane.get_by_test_id("generated").inner_text()
    pane.get_by_role("button", name="Use this password").click()
    ok["generator"] = len(made) == 20 and pane.get_by_test_id("edit-password").input_value() == made
    pane.get_by_test_id("edit-name").fill("Town planning portal (new)"); pane.get_by_role("button", name="Save").click(); page.wait_for_timeout(800)
    ok["saved"] = row(f, "Town planning portal (new)").count() == 1
    f.get_by_test_id("new-menu").get_by_role("button").first.click(); f.get_by_test_id("menu-login").click()
    pane.get_by_test_id("edit-name").fill("Added in the check"); pane.get_by_role("button", name="Save").click(); page.wait_for_timeout(800)
    ok["new item"] = row(f, "Added in the check").count() == 1
    f.get_by_placeholder("Search the vault").fill("timber"); page.wait_for_timeout(300)
    ok["search"] = f.get_by_test_id("vault-list").get_by_role("listitem").count() == 1
    f.get_by_placeholder("Search the vault").fill("")
    row(f, "Added in the check").click(); pane.get_by_role("button", name="Move to Trash").click(); page.wait_for_timeout(800)
    f.get_by_test_id("nav-trash").click(); page.wait_for_timeout(300)
    ok["trash"] = row(f, "Added in the check").count() == 1
    row(f, "Added in the check").click(); pane.get_by_role("button", name="Restore").click(); page.wait_for_timeout(800)
    ok["restore"] = row(f, "Added in the check").count() == 0
    f.get_by_test_id("nav-card").click(); row(f, "Studio card").click(); page.wait_for_timeout(500)
    ok["card number hidden"] = "4111111111111111" not in pane.inner_text()
    page.screenshot(path="/out/vault-5-card.png")
    f.get_by_test_id("nav-lock").click(); page.wait_for_timeout(500)
    ok["lock"] = "Your vault is locked" in f.inner_text("body") and "Studio card" not in f.inner_text("body")

    page, f = vault(browser, "dark"); unlock(page, f); row(f, "Town planning portal").click(); page.wait_for_timeout(1200)
    ok["dark: follows the theme"] = f.evaluate("() => document.documentElement.classList.contains('dark')")
    page.screenshot(path="/out/vault-6-dark.png")

    page, f = vault(browser, size=(390, 844), phone=True)
    page.screenshot(path="/out/vault-7-phone-locked.png"); unlock(page, f)
    page.screenshot(path="/out/vault-8-phone-list.png")
    row(f, "Town planning portal").click(); page.wait_for_timeout(1000)
    page.screenshot(path="/out/vault-9-phone-item.png")
    f.get_by_role("button", name="Back").click(); f.get_by_role("button", name="Menu").first.click(); page.wait_for_timeout(500)
    page.screenshot(path="/out/vault-10-phone-menu.png")
    ok["phone"] = f.get_by_test_id("nav-lock").count() == 1
    browser.close()
for e in errors[:5]: print("console:", e)
print(ok); print("vault preview ok:", len(ok) == 16 and all(ok.values()))
sys.exit(0 if ok and all(ok.values()) else 1)
