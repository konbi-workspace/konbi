"""Daily use in the Chat app: notifications, the app bar count and pop-ups, presence and
a custom status, and My threads; alice and bob in two browsers, alice also on a phone and
in the dark. Run: sh tests/run_chat_talk.sh e2e_chat_daily"""
import re, sys
from playwright.sync_api import sync_playwright
sys.path.insert(0, "/tests")
from chat_browser import D, MARK, Person, account_menu, avatar, chosen, finish, ok, settings_page, status_dialog

def app(who, path):
    """Goes to one of Chat's own addresses, as the menu would."""
    who.page.goto(f"https://mail.{D}/en/apps/chat{path}", wait_until="load")
    who.wait(who.find, 60)
    who.wait(lambda: who.f.locator("[data-testid=chat]").count() == 1, 30)
def nav(who, name): return who.f.locator("nav button[type=button]", has_text=name).first
def badge(page):
    v = page.locator("[data-plugin-page-link='chat/chat']").first.get_attribute("data-badge")
    return int(v) if v else 0
def rows(who, state=None):
    return who.f.locator(f"[data-notification{'=' + state if state else ''}]")
def row(who, text): return who.f.locator("[data-notification]", has_text=text)
def important(who, room): return nav(who, room).locator("[data-count=important]")
def choose(who, name):
    account_menu(who).get_by_role("menuitemradio", name=re.compile(name)).click()
def entry(who, name):
    account_menu(who).get_by_role("menuitem", name=re.compile(name)).click()
def save(who): who.page.get_by_role("button", name="Save", exact=True).click()
def dot(who, name):
    """The presence shown on a person's direct message in the menu."""
    return nav(who, name).locator("[role=img][title]").last.get_attribute("title")
def threads(who, text): return who.f.locator("[data-thread]", has_text=text)
def drawn(who):
    """Waits for the app's icons: it loads the less common ones after the screen."""
    return who.wait(lambda: who.f.evaluate("() => [...document.querySelectorAll('svg')].every((s) => s.childElementCount > 0)"), 40)

with sync_playwright() as p:
    browser = p.chromium.launch()
    alice, bob = Person(browser, "alice"), Person(browser, "bob")
    # What was there before is read and dismissed, so that counts are this run's.
    app(alice, "/notifications")
    alice.page.wait_for_timeout(2000)
    for _ in range(80):
        delete = alice.f.get_by_role("button", name="Delete notification")
        if not delete.count(): break
        delete.first.click(); alice.page.wait_for_timeout(250)
    ok["notifications start empty"] = alice.wait(lambda: rows(alice).count() == 0 and "No notifications" in alice.f.locator("section[aria-label=Notifications]").inner_text(), 20)

    app(alice, ""); alice.open("announcements"); bob.open("general")
    ok["no count in the app bar"] = alice.wait(lambda: badge(alice.page) == 0, 30)
    bob.send(f"@alice first {MARK}")
    ok["a mention counts on Notifications"] = alice.wait(lambda: nav(alice, "Notifications").locator("[data-count=important]").inner_text() == "1", 30)
    ok["and on its room"] = alice.wait(lambda: important(alice, "general").inner_text() == "1", 10)
    ok["and in the app bar at once"] = alice.wait(lambda: badge(alice.page) == 1, 10)
    alice.page.screenshot(path="/out/daily-menu.png")

    # Elsewhere in the webmail: the count stays and a new one pops up.
    alice.page.goto(f"https://mail.{D}/en", wait_until="load")
    ok["the count shows on Mail's page"] = alice.wait(lambda: badge(alice.page) == 1, 60)
    alice.page.wait_for_timeout(20000)                    # past the first reading
    bob.send(f"@alice second {MARK}")
    ok["a new mention pops up in Mail"] = alice.wait(lambda: alice.page.get_by_text("Bob Test mentioned you").count() >= 1, 45)
    alice.page.screenshot(path="/out/daily-popup.png")
    ok["without the message's words"] = alice.page.get_by_text(f"second {MARK}").count() == 0
    ok["and is counted"] = alice.wait(lambda: badge(alice.page) == 2, 20)

    # The list
    app(alice, "/notifications")
    ok["both are listed, unread"] = alice.wait(lambda: rows(alice, "unread").count() == 2, 20)
    ok["under today"] = alice.f.get_by_role("heading", name="Today").count() == 1
    ok["saying who, not what"] = row(alice, "Bob Test mentioned you").count() == 2 and f"first {MARK}" not in alice.f.locator("section[aria-label=Notifications]").inner_text()
    ok["in which room"] = "#general" in rows(alice).first.inner_text()
    ok["the reason shows on the face"] = drawn(alice) and alice.f.locator("[data-cause=at] svg path").count() >= 2
    alice.page.screenshot(path="/out/daily-notifications.png")
    alice.f.get_by_role("radio", name="Unread").click()
    ok["the filter is in the address"] = alice.wait(lambda: alice.page.url.endswith("/notifications/unread"), 10)
    alice.f.get_by_role("combobox", name="Kind").select_option("reactions")
    ok["a kind without any says so"] = alice.wait(lambda: alice.page.url.endswith("/notifications/unread/reactions") and rows(alice).count() == 0, 10)
    alice.f.get_by_role("combobox", name="Kind").select_option("mentions")
    ok["mentions are mentions"] = alice.wait(lambda: rows(alice).count() == 2, 10)
    app(alice, "/notifications")
    rows(alice).last.click()
    ok["a row leads to its message"] = alice.wait(lambda: "/r/" in alice.page.url and "/m/" in alice.page.url and alice.in_view(alice.messages(f"first {MARK}").first), 20)
    app(alice, "/notifications")
    ok["and is read then"] = alice.wait(lambda: rows(alice, "unread").count() == 0 and rows(alice).count() == 2, 20)
    ok["the count is gone"] = alice.wait(lambda: badge(alice.page) == 0, 20)
    rows(alice).first.get_by_role("button", name="Delete notification").click()
    ok["a row can be deleted"] = alice.wait(lambda: rows(alice).count() == 1, 10)
    alice.f.get_by_role("button", name="Dismiss read").click()
    ok["and the read ones dismissed"] = alice.wait(lambda: rows(alice).count() == 0, 15)

    # Notification rules: a room set quiet, then as before
    app(alice, "/notifications")
    alice.f.get_by_role("button", name="Notification rules").click()
    rule = lambda name: alice.f.get_by_role("combobox", name=name, exact=True)
    ok["the rules open in the webmail's Settings, for everywhere"] = settings_page(alice) and alice.wait(lambda: rule("Mentions of you").count() == 1 and rule("Direct messages").count() == 1, 20)
    alice.page.screenshot(path="/out/daily-rules.png")
    def room_rules():
        app(alice, ""); alice.open("general")
        alice.f.get_by_role("button", name="Room", exact=True).click()
        alice.f.get_by_role("menuitem", name="Notification rules").click()
        return settings_page(alice) and alice.wait(lambda: rule("Mentions of you").count() == 1 and rule("Direct messages").count() == 0, 20)
    ok["a room has its own, from its menu"] = room_rules()
    ok["which are those from above"] = rule("Mentions of you").input_value() == "inherit"
    rule("Mentions of you").select_option(label="Off")
    alice.page.wait_for_timeout(2000)
    room_rules()
    ok["a choice is saved"] = alice.wait(lambda: rule("Mentions of you").input_value() == "1", 20)
    app(alice, ""); alice.open("announcements")
    alice.page.wait_for_timeout(1500)
    bob.send(f"@alice unheard {MARK}")
    alice.page.wait_for_timeout(8000)
    ok["and a mention there then counts nothing"] = badge(alice.page) == 0 and important(alice, "general").count() == 0
    room_rules()
    rule("Mentions of you").select_option("inherit")
    alice.page.wait_for_timeout(2000)
    room_rules()
    ok["and can go back"] = alice.wait(lambda: rule("Mentions of you").input_value() == "inherit", 20)
    app(alice, ""); alice.open("general"); alice.open("announcements")

    # Presence
    app(alice, "/r/x")                                    # no room by that name: the menu is there
    app(alice, ""); alice.open("announcements"); bob.open("general")
    ok["one starts online"] = alice.wait(lambda: "Chat: Online" in chosen(alice), 30)
    ok["Chat's menu has no one's face at its foot"] = alice.f.locator("[data-testid=me]").count() == 0 and nav(alice, "Settings").count() == 0
    dm = "Alice Test"
    ok["the choices are in the account menu"] = alice.wait(lambda: account_menu(alice).get_by_role("menuitemradio").count() == 4, 10)
    alice.page.screenshot(path="/out/daily-status.png")
    alice.page.keyboard.press("Escape")
    choose(alice, "Do not disturb")
    ok["do not disturb is chosen"] = alice.wait(lambda: "Do not disturb" in chosen(alice), 15)
    ok["its dot is on the avatar"] = alice.page.get_by_test_id("account-presence").first.get_attribute("data-dot") == "busy"
    ok["others see it"] = bob.wait(lambda: dot(bob, dm) == "Do not disturb", 45)
    alice.page.goto(f"https://mail.{D}/en", wait_until="load")
    ok["Mail's page shows it too"] = alice.wait(lambda: "Do not disturb" in chosen(alice), 60)
    alice.page.wait_for_timeout(20000)                    # past the first reading
    bob.send(f"@alice quiet {MARK}")
    ok["then it still counts"] = alice.wait(lambda: badge(alice.page) == 1, 45)
    alice.page.wait_for_timeout(8000)
    ok["but nothing pops up"] = alice.page.get_by_text("Bob Test mentioned you").count() == 0
    # From Mail's page, without opening Chat.
    choose(alice, "Look offline")
    ok["looking offline, chosen from Mail"] = bob.wait(lambda: dot(bob, dm) == "Offline", 60)
    app(alice, ""); alice.open("announcements")
    ok["the choice stayed"] = alice.wait(lambda: "Look offline" in chosen(alice), 30)
    choose(alice, "Online")
    ok["and online again"] = bob.wait(lambda: dot(bob, dm) == "Online", 60)

    # A custom status
    entry(alice, "Set a status|Change status")
    form = status_dialog(alice)
    form.get_by_role("button", name="On vacation").click()
    alice.page.wait_for_timeout(800)
    alice.page.screenshot(path="/out/daily-status-editor.png")
    save(alice)
    ok["a ready-made status shows"] = alice.wait(lambda: "On vacation" in chosen(alice), 30)
    ok["beside the name for others"] = bob.wait(lambda: nav(bob, dm).locator("[data-testid=status-mark]", has_text="🌴").count() == 1, 20)
    entry(alice, "Change status")
    form = status_dialog(alice)
    form.get_by_role("textbox", name="Status").fill(f"busy {MARK}")
    form.get_by_role("button", name=re.compile("^Emoji:")).click()
    form.get_by_role("searchbox").fill("rocket"); form.get_by_role("searchbox").press("Enter")
    form.get_by_role("combobox", name="Clear it").select_option("1h")
    save(alice)
    ok["one's own words show"] = alice.wait(lambda: f"busy {MARK}" in chosen(alice), 30)
    ok["with their emoji"] = bob.wait(lambda: nav(bob, dm).locator("[data-testid=status-mark]", has_text="🚀").count() == 1, 20)
    entry(alice, "Clear status")
    ok["and can be cleared"] = alice.wait(lambda: f"busy {MARK}" not in chosen(alice), 15) and bob.wait(lambda: nav(bob, dm).locator("[data-testid=status-mark]").count() == 0, 20)

    # My threads
    bob.send(f"threadroot {MARK}")
    app(alice, ""); alice.open("general")
    root = alice.messages(f"threadroot {MARK}").first
    alice.sees(f"threadroot {MARK}")
    root.hover(); root.get_by_role("button", name="Reply in a thread").click()
    alice.f.locator("aside textarea").fill(f"mine {MARK}"); alice.f.locator("aside textarea").press("Enter")
    alice.wait(lambda: alice.f.locator("aside [data-message]", has_text=f"mine {MARK}").count() == 1)
    alice.open("announcements")
    count = bob.messages(f"threadroot {MARK}").first.get_by_role("button", name=re.compile("1 reply"))
    bob.wait(lambda: count.count() == 1); count.click()
    bob.f.locator("aside textarea").fill(f"theirs {MARK}"); bob.f.locator("aside textarea").press("Enter")
    nav(alice, "Threads").click()
    ok["Threads lists the followed one"] = alice.wait(lambda: threads(alice, f"threadroot {MARK}").count() == 1, 20)
    ok["unread"] = alice.wait(lambda: threads(alice, f"threadroot {MARK}").get_attribute("data-thread") == "unread", 20)
    ok["with its room"] = "#general" in threads(alice, f"threadroot {MARK}").inner_text()
    alice.page.screenshot(path="/out/daily-threads.png")
    alice.f.get_by_role("tab", name="Mine").click()
    ok["not among one's own"] = alice.wait(lambda: alice.page.url.endswith("/threads/mine") and threads(alice, f"threadroot {MARK}").count() == 0, 15)
    alice.f.get_by_role("tab", name="Followed").click()
    alice.f.get_by_role("radio", name="Unread").click()
    ok["among the unread"] = alice.wait(lambda: alice.page.url.endswith("/threads/unread") and threads(alice, f"threadroot {MARK}").count() == 1, 15)
    search = alice.f.get_by_role("searchbox", name="Search your threads")
    print("search offered:", search.count() == 1)
    if search.count():
        search.fill(f"theirs {MARK}")
        ok["search finds it by a reply"] = alice.wait(lambda: threads(alice, f"threadroot {MARK}").count() == 1 and alice.f.locator("[data-thread]").count() == 1, 30)
        search.fill("")
        alice.wait(lambda: threads(alice, f"threadroot {MARK}").count() == 1, 15)
    threads(alice, f"threadroot {MARK}").get_by_role("button", name="Mark as read").click()
    ok["marked read, it leaves the unread"] = alice.wait(lambda: threads(alice, f"threadroot {MARK}").count() == 0, 15)
    alice.f.get_by_role("radio", name="All").click()
    ok["and stays among all"] = alice.wait(lambda: threads(alice, f"threadroot {MARK}").get_attribute("data-thread") == "read", 15)
    threads(alice, f"threadroot {MARK}").click()
    ok["a row opens the thread"] = alice.wait(lambda: "/t/" in alice.page.url and alice.f.locator("aside [data-message]", has_text=f"theirs {MARK}").count() == 1, 20)
    nav(alice, "Threads").click()
    alice.wait(lambda: threads(alice, f"threadroot {MARK}").count() == 1, 15)
    threads(alice, f"threadroot {MARK}").get_by_role("button", name="Stop following").click()
    ok["and one can stop following"] = alice.wait(lambda: threads(alice, f"threadroot {MARK}").count() == 0, 15)

    # Dark, and a phone
    bob.open("general")
    bob.send(f"@alice looks {MARK}")
    dark = Person(browser, "alice", scheme="dark", path="/notifications")
    dark.wait(lambda: rows(dark).count() >= 1, 20)
    drawn(dark); dark.page.screenshot(path="/out/daily-dark-notifications.png")
    app(dark, "/threads"); dark.page.wait_for_timeout(2500); dark.page.screenshot(path="/out/daily-dark-threads.png")
    app(dark, "/r/x"); account_menu(dark); dark.page.wait_for_timeout(800); dark.page.screenshot(path="/out/daily-dark-status.png")
    phone = Person(browser, "alice", size=(390, 844), phone=True, path="/notifications")
    ok["a phone lists them"] = phone.wait(lambda: rows(phone).count() >= 1, 20)
    drawn(phone); phone.page.screenshot(path="/out/daily-phone-notifications.png")
    wide = phone.f.evaluate("() => document.documentElement.scrollWidth")
    ok["within its width"] = wide <= 390
    phone.f.get_by_role("button", name="Menu").click()
    ok["its menu has the rows"] = nav(phone, "Threads").count() == 1 and nav(phone, "Settings").count() == 0
    phone.page.screenshot(path="/out/daily-phone-menu.png")
    ok["a phone has one's status at the top"] = phone.wait(lambda: "Chat: " in chosen(phone), 30) and account_menu(phone).get_by_role("menuitemradio").count() == 4
    phone.page.wait_for_timeout(800); phone.page.screenshot(path="/out/daily-phone-status.png")
    account_menu(phone).get_by_role("menuitem", name=re.compile("Set a status|Change status")).click()
    ok["with the dialog"] = status_dialog(phone) is not None
    phone.page.wait_for_timeout(800); phone.page.screenshot(path="/out/daily-phone-status-editor.png")
    phone.page.get_by_role("button", name="Cancel", exact=True).click()
    nav(phone, "Threads").click(); phone.page.wait_for_timeout(2500); phone.page.screenshot(path="/out/daily-phone-threads.png")
    app(dark, "/notifications"); dark.f.get_by_role("button", name="Dismiss read").click()
    browser.close()
    finish()
