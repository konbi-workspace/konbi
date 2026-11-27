"""Tasks M3: a task from an email. alice mails herself (composer); the AI suggests the draft, opens the message, clicks
"Make a task", checks the draft (title without "Re:", notes from the body), creates it;
the task is in My tasks with "Open the email", which opens the message again.
Usage: python e2e_tasks_from_email.py"""
import os, re, sys, time
from playwright.sync_api import sync_playwright
sys.path.insert(0, "/tests")
from e2e_plugin import sign_in, D, USER
from e2e_page import page_frame

ok = {}
STAMP = int(time.time())
SUBJECT = f"Re: Venue quote {STAMP}"
ADDR = os.environ.get("E2E_ADDRESS", f"{USER}@konbi.test")   # the test users' mail domain

def send(page):
    """From alice to herself through the composer (mail from outside lands in Spam)."""
    page.get_by_role("button", name=re.compile("^Compose")).first.click(); page.wait_for_timeout(2500)
    page.get_by_placeholder("Recipient email addresses").fill(ADDR); page.keyboard.press("Enter")
    page.get_by_placeholder("Subject", exact=True).fill(SUBJECT)
    page.locator("[contenteditable=true]").last.click()
    page.keyboard.type(f"Hello, could you check the venue quote before Friday? Ref {STAMP}")
    page.get_by_role("button", name=re.compile("^Send$", re.I)).first.click(); page.wait_for_timeout(6000)
    page.goto(f"https://mail.{D}/en/mail/inbox", wait_until="load"); page.wait_for_timeout(4000)

def until(fn, t=30, page=None):
    for _ in range(t * 4):
        try:
            if fn(): return True
        except Exception: pass
        page.wait_for_timeout(250)
    return False

def main():
    with sync_playwright() as p:
        page = p.chromium.launch().new_context(viewport={"width": 1400, "height": 900}).new_page()
        page.on("console", lambda m: m.type in ("error", "warning") and print("CONSOLE", m.type, m.text[:300]))
        page.on("pageerror", lambda e: print("PAGEERROR", str(e)[:300]))
        sign_in(page); page.wait_for_timeout(2000)
        send(page)
        row = page.get_by_text(f"Venue quote {STAMP}").first
        for _ in range(12):
            if row.count(): break
            page.reload(); page.wait_for_timeout(5000)
        ok["email arrived"] = row.count() > 0
        row.click(); page.wait_for_timeout(1500)
        btn = page.get_by_role("button", name="Make a task")
        if not btn.count():   # in the toolbar's More menu when space is short
            page.get_by_role("button", name="More").first.click()
            btn = page.get_by_role("menuitem", name="Make a task")
        ok["action shown"] = btn.count() > 0
        btn.first.click()
        f = page_frame(page, "New task from this email", 30) or page_frame(page, "Create the task", 30)
        ok["dialog"] = bool(f) and until(lambda: f.locator("[data-testid=draft-title]").count() > 0, 30, page)
        # Before the AI answers, the subject without "Re:"; the AI may already have replaced it.
        ok["title cleaned"] = f.locator("[data-testid=draft-title]").input_value() == f"Venue quote {STAMP}" or f.locator("[data-testid=ai-status][data-state=done]").count() == 1
        ok["notes from body"] = "venue quote before Friday" in f.locator("[data-testid=draft-notes]").input_value()
        # The local AI (wiki decision 51) fills in title, due date and priority within ~30 s.
        ok["ai suggested"] = until(lambda: f.locator("[data-testid=ai-status]").get_attribute("data-state") in ("done", "notActionable"), 90, page)
        ok["ai due date"] = f.locator("[data-testid=draft-due]").input_value() != ""
        ai_title = f.locator("[data-testid=draft-title]").input_value()
        print("AI draft:", ai_title, "|", f.locator("[data-testid=draft-due]").input_value(), "| priority", f.locator("[data-testid=draft-priority]").input_value())
        ok["ai title"] = bool(ai_title.strip())
        f.locator("[data-testid=draft-title]").fill(f"Venue quote {STAMP}")   # what the user types wins
        page.screenshot(path="/out/tasks-from-email-dialog.png")
        f.get_by_role("button", name="Create the task").click()
        ok["created toast"] = until(lambda: f"Task created: Venue quote {STAMP}" in page.locator("body").inner_text(), 20, page)
        page.goto(f"https://mail.{D}/en/apps/tasks/tasks", wait_until="load")
        g = page_frame(page, "My tasks", 40)
        ok["in my tasks"] = until(lambda: g.locator("[data-testid=task-row]", has_text=f"Venue quote {STAMP}").count() == 1, 20, page)
        g.locator("[data-testid=task-row]", has_text=f"Venue quote {STAMP}").click()
        ok["open email button"] = until(lambda: g.get_by_role("button", name=re.compile("Open the email")).count() == 1, 15, page)
        page.screenshot(path="/out/tasks-from-email-panel.png")
        # Editing the notes keeps the link to the email.
        g.locator("[data-testid=panel-description]").fill("Checked with the venue"); g.locator("[data-testid=panel-title]").click(); page.wait_for_timeout(1500)
        g.locator("[data-testid=panel-close]").click(); g.locator("[data-testid=task-row]", has_text=f"Venue quote {STAMP}").click()
        ok["link survives edit"] = until(lambda: g.get_by_role("button", name=re.compile("Open the email")).count() == 1, 15, page)
        g.get_by_role("button", name=re.compile("Open the email")).click()
        ok["email reopened"] = until(lambda: "/apps/tasks" not in page.url and f"Venue quote {STAMP}" in page.locator("body").inner_text(), 20, page)
        # Clean up: delete the task.
        page.goto(f"https://mail.{D}/en/apps/tasks/tasks", wait_until="load"); g = page_frame(page, "My tasks", 40)
        until(lambda: g.locator("[data-testid=task-row]", has_text=f"Venue quote {STAMP}").count() == 1, 20, page)
        g.locator("[data-testid=task-row]", has_text=f"Venue quote {STAMP}").click()
        g.get_by_role("button", name="Delete task").click(); page.wait_for_timeout(500); g.get_by_role("button", name=re.compile("^Delete")).last.click()
        print(ok); print("from email ok:", all(ok.values()))
        return all(ok.values())

if __name__ == "__main__":
    sys.exit(0 if main() else 1)
