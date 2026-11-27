"""Tasks emails, opt-out per person (wiki decision 50): bob turns "Email me about my
tasks" off or on in Updates (EMAIL=off|on); the setting sticks after a reload.
scripts/test.sh then checks the relay drops or sends the next task email.
Usage: EMAIL=off python e2e_tasks_email_pref.py (as bob)"""
import os, sys
from playwright.sync_api import sync_playwright
sys.path.insert(0, "/tests")
from e2e_plugin import sign_in, D
from e2e_page import page_frame

want = os.environ.get("EMAIL", "off") == "on"
ok = {}

def box(f):
    return f.locator("[data-testid=email-pref]").get_by_role("checkbox")

with sync_playwright() as p:
    page = p.chromium.launch().new_page(viewport={"width": 1400, "height": 900})
    sign_in(page); page.wait_for_timeout(1500)
    page.goto(f"https://mail.{D}/en/apps/tasks/tasks/updates", wait_until="load")
    f = page_frame(page, "Updates", 40)
    for _ in range(80):
        if f.locator("[data-testid=email-pref]").count(): break
        page.wait_for_timeout(250)
    ok["switch shown"] = f.locator("[data-testid=email-pref]").count() == 1
    if box(f).is_checked() != want:
        box(f).click(); page.wait_for_timeout(2000)
    page.reload(wait_until="load"); f = page_frame(page, "Updates", 40)
    for _ in range(80):
        if f.locator("[data-testid=email-pref]").count(): break
        page.wait_for_timeout(250)
    ok["setting sticks"] = box(f).is_checked() == want
    print(ok); print("email pref ok:", all(ok.values()))
    sys.exit(0 if all(ok.values()) else 1)
