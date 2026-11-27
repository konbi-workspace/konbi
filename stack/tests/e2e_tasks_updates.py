"""Tasks M3: updates. Before this runs, alice gives bob a task and comments on it
(scripts/test.sh prepares that through the API: TASK_TITLE). bob sees a count on Tasks
in the app bar, both updates in Updates; opening one shows the task and marks it read;
"Mark all as read" clears the count.
Usage: TASK_TITLE=... python e2e_tasks_updates.py (as bob)"""
import os, re, sys
from playwright.sync_api import sync_playwright
sys.path.insert(0, "/tests")
from e2e_plugin import sign_in, D
from e2e_page import page_frame

ok = {}
TASK = os.environ["TASK_TITLE"]

def until(fn, page, t=20):
    for _ in range(t * 4):
        try:
            if fn(): return True
        except Exception: pass
        page.wait_for_timeout(250)
    return False

def badge(page):
    v = page.locator("[data-plugin-page-link='tasks/tasks']").first.get_attribute("data-badge")
    return int(v) if v else 0

with sync_playwright() as p:
    page = p.chromium.launch().new_context(viewport={"width": 1400, "height": 900}).new_page()
    sign_in(page); page.wait_for_timeout(2000)
    ok["count on Tasks"] = until(lambda: badge(page) >= 2, page, 90)   # first poll at start, then every minute
    start = badge(page)
    page.goto(f"https://mail.{D}/en/apps/tasks/tasks/updates", wait_until="load")
    f = page_frame(page, "Updates", 40)
    ok["updates listed"] = bool(f) and until(lambda: f.locator("[data-testid=update][data-unread=true]", has_text="Alice Test gave you a task").count() >= 1, page)
    ok["comment listed"] = f.locator("[data-testid=update]", has_text=f"Alice Test commented on {TASK}").count() >= 1
    page.screenshot(path="/out/tasks-updates.png")
    f.locator("[data-testid=update][data-unread=true]", has_text=f"Alice Test commented on {TASK}").first.click()
    ok["task opens"] = until(lambda: f.locator("[data-testid=panel-title]").count() == 1 and TASK in f.locator("[data-testid=panel-title]").input_value(), page)
    ok["count goes down"] = until(lambda: badge(page) == start - 1, page, 15)
    f.locator("[data-testid=panel-close]").click()
    f.get_by_role("button", name="Mark all as read").click()
    ok["all read"] = until(lambda: f.locator("[data-testid=update][data-unread=true]").count() == 0, page)
    ok["count cleared"] = until(lambda: badge(page) == 0, page, 15)
    print(ok); print("updates ok:", all(ok.values()))
    sys.exit(0 if all(ok.values()) else 1)
