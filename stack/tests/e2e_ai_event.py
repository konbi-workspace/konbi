"""AI step 3 (wiki decision 53): an event from an email. alice mails herself a meeting
proposal (composer), clicks "Add to calendar"; the AI fills day, time, length; she adds it;
the event is in her calendar on that day. Cleans up (deletes the event).
Usage: python e2e_ai_event.py"""
import os, re, sys, time, datetime as dt
from playwright.sync_api import sync_playwright
sys.path.insert(0, "/tests")
from e2e_plugin import sign_in, D, USER
from e2e_page import page_frame

ok = {}
STAMP = int(time.time())
SUBJECT = f"Point projet {STAMP}"
ADDR = os.environ.get("E2E_ADDRESS", f"{USER}@konbi.test")
DAY = dt.date.today() + dt.timedelta(days=3)
WHEN = f"{DAY.day} {['janvier','février','mars','avril','mai','juin','juillet','août','septembre','octobre','novembre','décembre'][DAY.month-1]} à 10h30"

def until(fn, t=30, page=None):
    for _ in range(t * 4):
        try:
            if fn(): return True
        except Exception: pass
        page.wait_for_timeout(250)
    return False

with sync_playwright() as p:
    page = p.chromium.launch().new_context(viewport={"width": 1400, "height": 900}).new_page()
    sign_in(page); page.wait_for_timeout(2000)
    page.get_by_role("button", name=re.compile("^Compose")).first.click(); page.wait_for_timeout(2500)
    page.get_by_placeholder("Recipient email addresses").fill(ADDR); page.keyboard.press("Enter")
    page.get_by_placeholder("Subject", exact=True).fill(SUBJECT)
    page.locator("[contenteditable=true]").last.click()
    page.keyboard.type(f"Salut, on peut faire un point sur le projet le {WHEN}, en visio ? Ça prendra 30 minutes.")
    page.get_by_role("button", name=re.compile("^Send$", re.I)).first.click(); page.wait_for_timeout(6000)
    page.goto(f"https://mail.{D}/en/mail/inbox", wait_until="load"); page.wait_for_timeout(4000)
    row = page.get_by_text(SUBJECT).first
    for _ in range(12):
        if row.count(): break
        page.reload(); page.wait_for_timeout(5000)
    ok["email arrived"] = row.count() > 0
    row.click(); page.wait_for_timeout(1500)
    btn = page.get_by_role("button", name="Add to calendar")
    if not btn.count():
        page.get_by_role("button", name="More").first.click(); btn = page.get_by_role("menuitem", name="Add to calendar")
    ok["action shown"] = btn.count() > 0
    btn.first.click()
    f = page_frame(page, "Add the event", 30)
    ok["dialog"] = bool(f) and until(lambda: f.locator("[data-testid=event-title]").count() > 0, 30, page)
    ok["ai suggested"] = until(lambda: f.locator("[data-testid=ai-status]").get_attribute("data-state") == "done", 90, page)
    got = (f.locator("[data-testid=event-date]").input_value(), f.locator("[data-testid=event-time]").input_value(), f.locator("[data-testid=event-duration]").input_value())
    print("AI event:", f.locator("[data-testid=event-title]").input_value(), got)
    ok["ai day"] = got[0] == DAY.isoformat()
    ok["ai time"] = got[1] == "10:30"
    ok["ai length"] = got[2] == "30"
    f.locator("[data-testid=event-title]").fill(SUBJECT)
    page.screenshot(path="/out/ai-event-dialog.png")
    f.get_by_role("button", name="Add the event").click()
    ok["created toast"] = until(lambda: f"Added to your calendar: {SUBJECT}" in page.locator("body").inner_text(), 20, page)
    page.goto(f"https://mail.{D}/en/calendar", wait_until="load"); page.wait_for_timeout(3000)
    # Week view around the day: the event is shown.
    for _ in range(3):
        if page.get_by_text(SUBJECT).count(): break
        page.get_by_role("button", name=re.compile("Next|Suivant", re.I)).first.click(); page.wait_for_timeout(2000)
    ok["in calendar"] = page.get_by_text(SUBJECT).count() > 0
    page.screenshot(path="/out/ai-event-calendar.png")
    if ok["in calendar"]:   # clean up
        page.get_by_text(SUBJECT).first.click(); page.wait_for_timeout(1500)
        d = page.get_by_role("button", name=re.compile("^Delete", re.I))
        if d.count():
            d.first.click(); page.wait_for_timeout(1000)
            c = page.get_by_role("button", name=re.compile("^Delete", re.I))
            if c.count(): c.last.click()
    print(ok); print("ai event ok:", all(ok.values()))
    sys.exit(0 if all(ok.values()) else 1)
