"""The calendar's own task list is off (wiki decision 48): no Tasks view in the
calendar, and no task switches in its settings. Tasks live in the Tasks app.
Usage: python e2e_calendar_no_tasks.py"""
import re, sys
from playwright.sync_api import sync_playwright
sys.path.insert(0, "/tests")
from e2e_plugin import sign_in, D

ok = {}
with sync_playwright() as p:
    page = p.chromium.launch().new_page(viewport={"width": 1400, "height": 900})
    sign_in(page); page.wait_for_timeout(1500)
    page.goto(f"https://mail.{D}/en/calendar", wait_until="load"); page.wait_for_timeout(5000)
    page.screenshot(path="/out/calendar-no-tasks.png")
    ok["calendar loads"] = page.get_by_role("button", name=re.compile("^Today$")).count() > 0
    ok["no tasks view"] = page.get_by_role("button", name=re.compile(r"^Tasks$")).count() == 0 and page.get_by_role("tab", name=re.compile(r"^Tasks$")).count() == 0
    page.goto(f"https://mail.{D}/en/settings/calendar", wait_until="load"); page.wait_for_timeout(4000)
    body = page.locator("body").inner_text()
    ok["no task settings"] = "Show tasks on calendar" not in body and "Enable tasks" not in body
    page.screenshot(path="/out/calendar-settings.png")
    print(ok); print("calendar no tasks ok:", all(ok.values()))
    sys.exit(0 if all(ok.values()) else 1)
