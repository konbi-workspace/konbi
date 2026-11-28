"""Talking in the Chat app (bulwark-chatto /apps/chat), alice and bob in two browsers:
reading and writing live, typing, the "New" rule, drafts, older messages, a message sent
while the server is away, a read-only room and a phone. tests/run_chat_talk.sh prepares
the rooms and does the server's steps through files in /out.
Needs BASE_DOMAIN, TEST_USER_PASSWORD, CHAT_BOB_ID, CHAT_ALICE_ID, CHAT_MARK (new each run)."""
import re, sys
from playwright.sync_api import sync_playwright
sys.path.insert(0, "/tests")
from chat_browser import MARK, Person, ask, finish, ok

with sync_playwright() as p:
    browser = p.chromium.launch()
    alice, bob = Person(browser, "alice"), Person(browser, "bob")
    ok["alice opens general"] = alice.open("general")
    ok["bob opens general"] = bob.open("general")
    ok["it opens at the newest message"] = alice.wait(alice.at_bottom, 10)

    bob.box().press_sequentially(f"typing {MARK}", delay=40)
    ok["typing shows to the other"] = alice.wait(lambda: "Bob Test is typing" in alice.f.locator("[data-testid=typing]").inner_text(), 10)
    bob.send(f"**bold {MARK}** :tada:")
    ok["a message arrives live"] = alice.sees(f"bold {MARK}")
    ok["and is followed"] = alice.wait(lambda: alice.at_bottom() and alice.f.get_by_role("button", name="Jump to present").count() == 0, 5)
    ok["formatted, with the emoji"] = alice.messages(f"bold {MARK}").locator("strong").count() == 1 and "🎉" in alice.messages(f"bold {MARK}").last.inner_text()
    ok["typing ends with the message"] = alice.wait(lambda: alice.f.locator("[data-testid=typing]").inner_text().strip() == "", 5)
    ok["the writer sees it once, as sent"] = bob.wait(lambda: bob.messages(f"bold {MARK}").count() == 1 and bob.f.get_by_text("Sending…").count() == 0)
    ok["and the box is empty"] = bob.box().input_value() == ""
    ok["with the writer's name and initials"] = "Bob Test" in alice.messages(f"bold {MARK}").last.inner_text() or alice.f.locator("[data-message]", has_text="Bob Test").count() > 0
    bob.box().fill("two lines"); bob.box().press("Shift+Enter"); bob.box().press_sequentially(MARK)
    ok["Shift+Enter starts a line"] = bob.box().input_value() == f"two lines\n{MARK}"
    bob.box().press("Enter")
    both = alice.messages("two lines").filter(has_text=MARK)
    ok["and Enter sends both"] = alice.wait(lambda: both.count() == 1 and both.locator("br").count() == 1 and alice.at_bottom(), 10)
    alice.page.screenshot(path="/out/talk-light.png")

    # Drafts, the New rule and the unread mark.
    alice.box().fill(f"draft {MARK}")
    ok["another room opens"] = alice.open("announcements")
    ok["an ordinary member can't write in announcements"] = alice.wait(lambda: alice.f.locator("[data-testid=read-only]").count() == 1 and alice.box().count() == 0, 10)
    alice.page.wait_for_timeout(1000)
    bob.send(f"while away {MARK}")
    ok["the room is marked unread"] = alice.wait(lambda: alice.row("general").get_attribute("data-unread") == "true")
    alice.open("general")
    ok["the draft is still there"] = alice.wait(lambda: alice.box().input_value() == f"draft {MARK}", 10)
    ok["a New rule stands before the new message"] = alice.wait(lambda: alice.f.locator("[data-new]").count() == 1 and
        alice.f.locator("[data-new]").bounding_box()["y"] < alice.messages(f"while away {MARK}").bounding_box()["y"], 10)
    ok["reading clears the mark"] = alice.wait(lambda: alice.row("general").get_attribute("data-unread") is None, 10)
    alice.box().fill("")
    alice.page.reload(wait_until="load"); alice.wait(alice.find, 60)
    ok["after a reload the room opens again"] = alice.wait(lambda: alice.find() and alice.f.locator("h1", has_text="general").count() == 1, 40)
    ok["and a cleared draft stays cleared"] = alice.wait(lambda: alice.box().count() == 1, 10) and (alice.page.wait_for_timeout(800) or alice.box().input_value() == "")

    # More unread than one page: read, then the runner writes 70 into the direct message.
    ok["the direct message opens"] = alice.open("Bob Test") and alice.wait(lambda: alice.row("Bob Test").get_attribute("data-unread") is None, 15)
    alice.open("general")
    ask(alice.page, "history")
    alice.wait(lambda: alice.row("Bob Test").get_attribute("data-unread") == "true")
    alice.open("Bob Test")
    ok["it opens at the first unread, however far back"] = alice.wait(lambda: alice.f.locator("[data-new]").count() == 1 and alice.in_view(alice.f.locator("[data-new]")) and alice.in_view(alice.messages(f"history 01 {MARK}")), 20)
    alice.page.screenshot(path="/out/talk-new.png")
    alice.f.get_by_role("button", name="Jump to present").click()
    ok["from there to the newest"] = alice.wait(lambda: alice.at_bottom() and alice.in_view(alice.messages(f"history 70 {MARK}")), 10)

    # Older messages, in a fresh page: only the newest are read.
    alice.page.reload(wait_until="load")
    alice.wait(lambda: alice.find() and alice.f.locator("h1", has_text="Bob Test").count() == 1, 40)
    ok["a read conversation opens at the newest"] = alice.sees(f"history 70 {MARK}") and alice.wait(alice.at_bottom, 10)
    ok["the oldest isn't read yet"] = alice.messages(f"history 01 {MARK}").count() == 0
    def up():
        alice.f.locator("[data-testid=timeline]").evaluate("e => e.scrollTop = 0")
        alice.page.wait_for_timeout(500)
        return alice.messages(f"history 01 {MARK}").count() == 1
    ok["scrolling up reads older ones"] = alice.wait(up, 30)
    ok["offers the way back"] = alice.wait(lambda: alice.f.get_by_role("button", name="Jump to present").count() == 1, 5)
    first = alice.messages(f"history 01 {MARK}")
    first.scroll_into_view_if_needed(); alice.page.wait_for_timeout(1000)
    where = first.bounding_box()["y"]
    bob.open("Alice Test"); bob.send(f"later {MARK}")
    ok["a new message doesn't move someone reading above"] = alice.sees(f"later {MARK}") and (alice.page.wait_for_timeout(800) or abs(first.bounding_box()["y"] - where) < 3)
    ok["and counts as unread"] = alice.wait(lambda: alice.row("Bob Test").get_attribute("data-unread") == "true", 10)
    alice.f.get_by_role("button", name="Jump to present").click()
    ok["jump to present returns to the newest"] = alice.wait(lambda: alice.at_bottom() and alice.in_view(alice.messages(f"later {MARK}")), 10)
    ok["and is gone there"] = alice.wait(lambda: alice.f.get_by_role("button", name="Jump to present").count() == 0, 5)
    ok["reading it clears mark and count"] = alice.wait(lambda: alice.row("Bob Test").get_attribute("data-unread") is None and not re.search(r"\d", alice.row("Bob Test").inner_text()), 15)

    # Sent while the server is away: kept, said, then sent once.
    ask(alice.page, "stop")
    alice.send(f"offline {MARK}")
    ok["a message on its way is shown"] = alice.sees(f"offline {MARK}", 5)
    ok["then said not to be sent"] = alice.wait(lambda: alice.messages(f"offline {MARK}").get_by_text("Not sent").count() == 1, 90)
    alice.page.screenshot(path="/out/talk-failed.png")
    ask(alice.page, "start")
    ok["the connection returns"] = alice.wait(lambda: alice.f.locator("[data-testid=status]").inner_text() == "Connected", 90)
    ok["with the messages, and the unsent one under its writer"] = alice.sees(f"later {MARK}", 60) and alice.messages(f"offline {MARK}").count() == 1 and "Someone" not in alice.f.locator("[data-testid=timeline]").inner_text()
    alice.page.screenshot(path="/out/talk-back.png")
    alice.messages(f"offline {MARK}").get_by_role("button", name="Retry").click()
    ok["retry sends it"] = alice.wait(lambda: alice.messages(f"offline {MARK}").count() == 1 and alice.f.get_by_text("Not sent").count() == 0 and alice.f.get_by_text("Sending…").count() == 0, 30)
    ok["and the other gets it once"] = bob.sees(f"offline {MARK}", 60) and (bob.page.wait_for_timeout(1500) or bob.messages(f"offline {MARK}").count() == 1)

    dark = Person(browser, "alice", scheme="dark")
    dark.open("general"); dark.sees(f"while away {MARK}"); dark.page.screenshot(path="/out/talk-dark.png")
    phone = Person(browser, "alice", size=(390, 844), phone=True)
    phone.row("general").tap()
    ok["phone: the conversation alone"] = phone.wait(lambda: phone.box().count() == 1 and phone.f.locator("nav[aria-label=Chat]").count() == 0)
    phone.box().fill(f"from the phone {MARK}"); phone.f.get_by_role("button", name="Send").tap()
    ok["phone: Send sends"] = phone.sees(f"from the phone {MARK}") and bob.open("general") and bob.sees(f"from the phone {MARK}")
    ok["phone: nothing overflows"] = phone.f.evaluate("() => document.documentElement.scrollWidth <= window.innerWidth + 1")
    phone.page.screenshot(path="/out/talk-phone.png")
    browser.close()

finish()
