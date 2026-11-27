"""Tasks (bulwark-vikunja M1): alice makes a project and a task, edits it in the panel
(due date, priority, label), assigns bob (who can't see the project yet: it's shared
automatically), and bob finds it in My tasks. Cleans up (archives the project).
Usage: python e2e_tasks.py (as alice, then bob)"""
import re, sys, time
from playwright.sync_api import sync_playwright
sys.path.insert(0, "/tests")
import e2e_plugin
from e2e_plugin import sign_in, D
from e2e_page import page_frame

ok = {}
PROJECT = f"E2E project {int(time.time())}"
TASK = f"Prepare the launch {int(time.time())}"

def toast(page, text, t=30):
    for _ in range(t * 4):
        if re.search(text, page.locator("body").inner_text(), re.I): return True
        page.wait_for_timeout(250)
    return False

def tasks_frame(page, sub="", needle="My tasks"):
    page.goto(f"https://mail.{D}/en/apps/tasks/tasks{('/' + sub) if sub else ''}", wait_until="load")
    f = page_frame(page, needle, 40)
    if not f: page.screenshot(path="/out/tasks-x.png"); sys.exit(f"tasks page didn't load ({needle})")
    return f

def wait_for(f, sel, t=20):
    for _ in range(t * 4):
        if f.locator(sel).count(): return True
        f.page.wait_for_timeout(250)
    return False

def main():
    with sync_playwright() as p:
        b = p.chromium.launch()
        # alice
        e2e_plugin.USER = "alice"
        page = b.new_context(viewport={"width": 1400, "height": 900}).new_page()
        sign_in(page); page.wait_for_timeout(1500)
        f = tasks_frame(page)
        ok["my tasks"] = wait_for(f, "[data-testid=tasks-page]")
        f.get_by_role("button", name="New project").click()
        f.locator("[data-testid=new-project-name]").fill(PROJECT); f.locator("[data-testid=new-project-name]").press("Enter")
        ok["project created"] = wait_for(f, f"[data-testid=view-title]:has-text('{PROJECT}')")
        f.locator("[data-testid=quick-add]").fill(TASK); f.locator("[data-testid=quick-add]").press("Enter")
        ok["task added"] = wait_for(f, f"[data-testid=task-row]:has-text('{TASK}')")
        f.locator("[data-testid=task-row]", has_text=TASK).click()
        ok["panel"] = wait_for(f, "[data-testid=panel-title]")
        f.locator("[data-testid=panel-due]").fill("2026-12-04T15:00"); page.wait_for_timeout(1200)
        f.locator("[data-testid=panel-priority]").select_option("4"); page.wait_for_timeout(1200)
        f.locator("[data-testid=label-input]").fill("launch"); f.locator("[data-testid=label-input]").press("Enter"); page.wait_for_timeout(1500)
        ok["label"] = "launch" in f.locator("[data-testid=task-row]", has_text=TASK).inner_text()
        f.locator("[data-testid=assign-search]").fill("bob")
        ok["bob found"] = wait_for(f, "[data-testid=assign-choice]")
        f.locator("[data-testid=assign-choice]").first.click()
        ok["assigned"] = toast(page, r"Assigned to Bob")
        ok["assignee chip"] = wait_for(f, "[data-testid=assignee]:has-text('Bob')")
        page.wait_for_timeout(1000)
        row = f.locator("[data-testid=task-row]", has_text=TASK).inner_text()
        ok["row shows due and priority"] = "Dec 4" in row and "!!" in row
        # M2: comment, file
        f.locator("[data-testid=comment-input]").fill("Please check the venue")
        f.locator("[data-testid=comment-send]").click()
        ok["comment"] = wait_for(f, "[data-testid=comment]:has-text('Please check the venue')")
        f.locator("[data-testid=attach-input]").set_input_files(files=[{"name": "brief.txt", "mimeType": "text/plain", "buffer": b"launch brief"}])
        ok["file attached"] = wait_for(f, "[data-testid=attachment]:has-text('brief.txt')")
        page.screenshot(path="/out/tasks-1-alice.png")
        project_url = page.url
        # bob
        e2e_plugin.USER = "bob"
        page2 = b.new_context(viewport={"width": 1400, "height": 900}).new_page()
        sign_in(page2); page2.wait_for_timeout(1500)
        g = tasks_frame(page2)
        wait_for(g, "[data-testid=task-row]", 15)
        ok["bob sees it"] = g.locator("[data-testid=task-row]", has_text=TASK).count() == 1
        ok["in upcoming"] = g.locator("[data-testid=group-upcoming] [data-testid=task-row]", has_text=TASK).count() == 1
        page2.screenshot(path="/out/tasks-2-bob.png")
        g.locator("[data-testid=task-row]", has_text=TASK).locator("button[role=checkbox], input[type=checkbox]").first.click()
        ok["bob marks done"] = toast(page2, r"Done: ")
        # alice: Assigned by me, then the board
        f.locator("[data-testid=panel-close]").click()
        f.locator("[data-testid=nav-assigned]").click()
        f.locator("[data-testid=more]").click(); f.locator("[data-testid=menu-done]").click()
        ok["assigned by me"] = wait_for(f, f"[data-testid=assigned-group]:has-text('Bob') [data-testid=task-row]:has-text('{TASK}')")
        f.locator("[data-testid=nav-project]", has_text=PROJECT).click()
        f.locator("[data-testid=mode-board]").click()
        ok["board"] = wait_for(f, "[data-testid=board-column]")
        todo = f.locator("[data-testid=board-column]").first
        todo.locator("[data-testid=card-add]").click()
        todo.locator("[data-testid=card-add-input]").fill("Book the room"); todo.locator("[data-testid=card-add-input]").press("Enter")
        ok["card added"] = wait_for(f, "[data-testid=board-card]:has-text('Book the room')")
        f.locator("[data-testid=board-card]", has_text="Book the room").drag_to(f.locator("[data-testid=board-column]").nth(1))
        page.wait_for_timeout(1500)
        ok["card moved"] = f.locator("[data-testid=board-column]").nth(1).locator("[data-testid=board-card]", has_text="Book the room").count() == 1
        page.screenshot(path="/out/tasks-3-board.png")
        # Clean up as alice: archive the project (also checks Archive).
        f.locator("[data-testid=more]").click(); f.locator("[data-testid=menu-archive]").click()
        ok["archived"] = toast(page, "archived") and f.locator("[data-testid=nav-project]", has_text=PROJECT).count() == 0
        print(ok)
        print("tasks ok:", all(ok.values()))
        return PROJECT, all(ok.values())

if __name__ == "__main__":
    name, good = main()
    sys.exit(0 if good else 1)
