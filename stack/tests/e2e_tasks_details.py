"""Tasks 0.11 (bulwark-vikunja): due date, repeat and reminders; notes with a checklist;
subtasks and links; what the rows say; a reminder arriving in Updates; with PROJECT_MANY
(prepare_tasks_many.py), all 55 tasks of a project in the list and on the board. Cleans up.
Usage: python e2e_tasks_details.py [many-project-id]"""
import datetime, re, sys, time
from playwright.sync_api import sync_playwright
sys.path.insert(0, "/tests")
import e2e_plugin
from e2e_plugin import sign_in, D
from e2e_page import page_frame
from e2e_tasks import toast, tasks_frame, wait_for

ok = {}
PROJECT = f"E2E details {int(time.time())}"
MANY = sys.argv[1] if len(sys.argv) > 1 else None

def check(name, value):
    ok[name] = bool(value); print("PASS" if value else "FAIL", name, flush=True)

def until(page, test, t=20):
    for _ in range(t * 4):
        try:
            if test(): return True
        except Exception: pass
        page.wait_for_timeout(250)
    return False

def add(f, title):
    f.locator("[data-testid=quick-add]").fill(title); f.locator("[data-testid=quick-add]").press("Enter")
    wait_for(f, f"[data-testid=task-row]:has-text('{title}')")

def main():
    with sync_playwright() as p:
        b = p.chromium.launch()
        e2e_plugin.USER = "alice"
        ctx = b.new_context(viewport={"width": 1440, "height": 900}, locale="en-GB", timezone_id="Europe/Paris")
        page = ctx.new_page(); errors = []
        page.on("pageerror", lambda e: errors.append(str(e)))
        sign_in(page); page.wait_for_timeout(1500)
        f = tasks_frame(page)
        f.get_by_role("button", name="New project").click()
        f.locator("[data-testid=new-project-name]").fill(PROJECT); f.locator("[data-testid=new-project-name]").press("Enter")
        wait_for(f, f"[data-testid=view-title]:has-text('{PROJECT}')")
        project_url = page.url
        add(f, "Order the kitchen"); add(f, "Plumbing first")
        # by the start of the row: a subtask's row names its parent too
        row = lambda title: f.locator("[data-testid=task-row]", has_text=re.compile("^" + re.escape(title))).first
        row("Order the kitchen").click(); wait_for(f, "[data-testid=panel-title]")
        panel = f.locator("[data-testid=task-panel]")
        check("repeat needs a date", f.locator("[data-testid=panel-repeat]").is_disabled())
        due = (datetime.datetime.now() + datetime.timedelta(days=10)).strftime("%Y-%m-%dT10:00")
        f.locator("[data-testid=panel-due]").fill(due); check("repeat offered", until(page, lambda: f.locator("[data-testid=panel-repeat]").is_enabled()))
        f.locator("[data-testid=panel-repeat]").select_option("weekly"); page.wait_for_timeout(800)
        f.locator("[data-testid=reminder-add]").select_option("86400"); check("reminder before due", wait_for(f, "[data-testid=reminder]:has-text('1 day before')"))
        # a reminder in a minute or two, to see it arrive
        panel.get_by_role("button", name="Assign to me").click(); page.wait_for_timeout(1200)
        soon = (datetime.datetime.now(datetime.timezone.utc).astimezone(datetime.timezone(datetime.timedelta(hours=1))) + datetime.timedelta(minutes=2)).strftime("%Y-%m-%dT%H:%M")
        f.locator("[data-testid=reminder-add]").select_option("at"); f.locator("[data-testid=reminder-date]").fill(soon); f.locator("[data-testid=reminder-date]").press("Enter")
        check("reminder at a date", until(page, lambda: f.locator("[data-testid=reminder]").count() == 2))
        # notes: bold, a checklist typed with the toolbar
        notes = f.locator("[data-testid=panel-description]")
        notes.click(); f.locator("[data-testid=tool-bold]").click(); page.keyboard.type("Before ordering"); f.locator("[data-testid=tool-bold]").click()
        page.keyboard.press("Enter"); f.locator("[data-testid=tool-taskList]").click()
        page.keyboard.type("measure the wall"); page.keyboard.press("Enter"); page.keyboard.type("choose the fronts")
        notes.locator("input[type=checkbox]").first.click(); page.wait_for_timeout(1800)
        # pasted formatting stays, and pasted markup runs nothing
        notes.evaluate("""e => { const d = new DataTransfer();
            d.setData('text/html', '<meta charset="utf-8"><p>Pasted <b>bold</b> <a href="https://example.org/x">link</a></p><img src="x" onerror="window.__pasted = 1"><script>window.__pasted = 2</script>');
            d.setData('text/plain', 'Pasted bold link');
            const s = getSelection(), r = document.createRange(); r.selectNodeContents(e); r.collapse(false); s.removeAllRanges(); s.addRange(r);
            setTimeout(() => { const ev = new ClipboardEvent('paste', { clipboardData: d, bubbles: true, cancelable: true }); e.dispatchEvent(ev); window.__handled = [ev.defaultPrevented, ev.clipboardData && ev.clipboardData.types.join()]; }, 200); }""")
        check("paste keeps formatting", until(page, lambda: notes.locator("strong", has_text="bold").count() == 1 and notes.locator('a[href="https://example.org/x"]').count() == 1))
        if not ok["paste keeps formatting"]: print("handled", notes.evaluate("() => window.__handled"), "|", notes.inner_html()[-700:]); print("errors", errors[:3])
        check("paste runs nothing", notes.evaluate("() => window.__pasted === undefined"))
        page.wait_for_timeout(1500)
        # subtasks
        for name in ("Pick the tap", "Pick the sink"):
            f.locator("[data-testid=subtask-add]").fill(name); f.locator("[data-testid=subtask-add]").press("Enter")
            wait_for(f, f"[data-testid=subtask]:has-text('{name}')")
        f.locator("[data-testid=subtask]", has_text="Pick the tap").locator("[role=checkbox]").click()
        check("subtask ticked", wait_for(f, "[data-testid=subtasks]:has-text('1/2')"))
        # link
        f.locator("[data-testid=link-kind]").select_option("blocked"); f.locator("[data-testid=link-search]").fill("Plumbing")
        wait_for(f, "[data-testid=link-choice]"); f.locator("[data-testid=link-choice]", has_text=PROJECT).first.click()
        check("linked", wait_for(f, "[data-testid=link]:has-text('Plumbing first')"))
        check("row: subtasks", until(page, lambda: "1/2" in row("Order the kitchen").inner_text()))
        check("row: blocked and repeat", until(page, lambda: row("Order the kitchen").locator("[data-testid=mark-blocked]").count() == 1 and row("Order the kitchen").locator("[data-testid=mark-repeat]").count() == 1))
        check("row: part of", row("Pick the sink").locator("[data-testid=mark-parent]").count() == 1)
        page.screenshot(path="/out/details-1-panel.png")
        f.locator("[data-testid=task-panel] > div").nth(1).evaluate("e => e.scrollTop = e.scrollHeight"); page.wait_for_timeout(400)
        page.screenshot(path="/out/details-2-panel-below.png")
        # all of it still there after a reload
        page.goto(project_url, wait_until="load"); f = page_frame(page, "Order the kitchen", 40)
        wait_for(f, "[data-testid=task-row]")
        row("Order the kitchen").click(); wait_for(f, "[data-testid=panel-description]")
        notes = f.locator("[data-testid=panel-description]")
        check("notes kept", until(page, lambda: notes.locator("strong", has_text="Before ordering").count() == 1 and notes.locator("li[data-checked=true]", has_text="measure the wall").count() == 1 and notes.locator("li[data-checked=false]", has_text="choose the fronts").count() == 1))
        check("repeat kept", f.locator("[data-testid=panel-repeat]").input_value() == "weekly")
        check("reminders kept", f.locator("[data-testid=reminder]").count() == 2)
        f.locator("[data-testid=subtask] [data-testid=task-link]", has_text="Pick the sink").click()
        check("subtask opens", wait_for(f, "[data-testid=parent]:has-text('Order the kitchen')"))
        f.locator("[data-testid=parent] [data-testid=task-link]").click(); wait_for(f, "[data-testid=subtasks]:has-text('1/2')")
        # the reminder arrives
        got = False
        for _ in range(20):
            f.locator("[data-testid=nav-updates]").click(); page.wait_for_timeout(1000)
            if re.search(r"Reminder: Order the kitchen", f.locator("body").inner_text()): got = True; break
            f.locator("[data-testid=nav-my]").click(); page.wait_for_timeout(11000)
        check("reminder arrived", got)
        page.goto(project_url, wait_until="load"); f = page_frame(page, "Order the kitchen", 40); wait_for(f, "[data-testid=task-row]")
        # dark and narrow
        row("Order the kitchen").click(); wait_for(f, "[data-testid=panel-description]")
        page.emulate_media(color_scheme="dark"); page.wait_for_timeout(800); page.screenshot(path="/out/details-3-dark.png"); page.emulate_media(color_scheme="light")
        page.set_viewport_size({"width": 400, "height": 860}); page.wait_for_timeout(1200); page.screenshot(path="/out/details-4-narrow.png"); page.set_viewport_size({"width": 1440, "height": 900}); page.wait_for_timeout(800)
        # done: it comes back next week
        row("Order the kitchen").locator("[role=checkbox]").click()
        check("done, next date", toast(page, r"Done: Order the kitchen\. Next: "))
        check("still open", wait_for(f, "[data-testid=task-row]:has-text('Order the kitchen')"))
        f.locator("[data-testid=mode-board]").click()
        check("board signs", wait_for(f, "[data-testid=board-card] [data-testid=mark-parent]"))
        page.screenshot(path="/out/details-5-board.png")
        f.locator("[data-testid=mode-list]").click()
        f.locator("[data-testid=more]").click(); f.locator("[data-testid=menu-delete]").click(); f.locator("[data-testid=delete-yes]").click()
        check("cleaned up", toast(page, "deleted"))
        if MANY:
            page.goto(f"https://mail.{D}/en/apps/tasks/projects/{MANY}", wait_until="load"); f = page_frame(page, "Item 01", 40)
            check("list has all 55", until(page, lambda: f.locator("[data-testid=task-row]").count() == 55))
            f.locator("[data-testid=mode-board]").click()
            check("board has all 55", until(page, lambda: f.locator("[data-testid=board-card]").count() == 55))
            f.locator("[data-testid=mode-list]").click()
            f.locator("[data-testid=more]").click(); f.locator("[data-testid=menu-delete]").click(); f.locator("[data-testid=delete-yes]").click()
            check("many cleaned up", toast(page, "deleted"))
        check("no page errors", not errors)
        if errors: print(errors[:5])
        print("task details ok:", all(ok.values()))
        sys.exit(0 if all(ok.values()) else 1)

main()
