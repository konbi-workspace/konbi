"""Tasks (bulwark-vikunja M0): the page loads with the person's automatic key and lists the
tasks assigned to them. Usage: E2E_USER=alice python e2e_tasks.py"""
import sys
from playwright.sync_api import sync_playwright
sys.path.insert(0, "/tests")
from e2e_plugin import sign_in, D
from e2e_page import page_frame
with sync_playwright() as p:
    page = p.chromium.launch().new_page(viewport={"width": 1400, "height": 900})
    sign_in(page); page.wait_for_timeout(1500)
    page.goto(f"https://mail.{D}/en/apps/tasks/tasks", wait_until="load")
    f = page_frame(page, "My tasks", 40); page.wait_for_timeout(2500)
    txt = f.locator("[data-testid=tasks-page]").inner_text() if f else ""
    page.screenshot(path="/out/tasks.png")
    ok = {"page": bool(f), "assigned task listed": "M0 check for alice" in txt, "project shown": "Launch" in txt}
    print(ok); print("tasks ok:", all(ok.values())); sys.exit(0 if all(ok.values()) else 1)
