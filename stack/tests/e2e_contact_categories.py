"""Contacts shows a project as a category on its contacts' cards (wiki decision 100). Needs
the example project (example-project/). Usage: E2E_USER=alice python e2e_contact_categories.py"""
import sys
from playwright.sync_api import sync_playwright
sys.path.insert(0, "/tests")
from e2e_plugin import sign_in, D

NAME = "Lambert house renovation"
ok = {}
with sync_playwright() as p:
    page = p.chromium.launch().new_context(viewport={"width": 1440, "height": 900}).new_page()
    errors = []; page.on("pageerror", lambda e: errors.append(str(e)[:300]))
    sign_in(page); page.wait_for_timeout(1500)
    page.goto(f"https://mail.{D}/en/contacts", wait_until="load"); page.wait_for_timeout(6000)
    category = page.get_by_text(NAME, exact=True).first
    ok["the project is a category"] = category.count() == 1 and category.is_visible()
    category.click(); page.wait_for_timeout(2000)
    ok["with its contacts"] = all(page.get_by_text(n).count() >= 1 for n in ("Claire Lambert", "Marc Petit", "Nadia Rossi", "Planning office"))
    page.get_by_text("Claire Lambert").first.click(); page.wait_for_timeout(3000)
    page.screenshot(path="/out/contacts-category.png")
    ok["no page errors"] = not errors
    if errors: print(errors[:3])
for name, passed in ok.items(): print("PASS" if passed else "FAIL", name)
print("contact category screen ok:", len(ok) == 3 and all(ok.values()))
