"""Replies, threads, reactions, editing, deleting and suggestions in the Chat app, alice
and bob in two browsers and alice on a phone. Run: sh tests/run_chat_talk.sh e2e_chat_threads"""
import re, sys
from playwright.sync_api import sync_playwright
sys.path.insert(0, "/tests")
from chat_browser import MARK, Person, ask, finish, ok

def room(who, text): return who.f.locator("section [data-message]", has_text=text)
def pane(who): return who.f.locator("aside[aria-label=Thread]")
def threaded(who, text): return pane(who).locator("[data-message]", has_text=text)
def tool(who, message, name):
    """Points at a message and presses one of its buttons."""
    message.hover()
    message.get_by_role("button", name=name, exact=True).click()
def menu(who, message, item):
    tool(who, message, "More")
    who.f.get_by_role("menuitem", name=item).click()
def write(who, text, inside="section"):
    box = who.f.locator(f"{inside} textarea").last
    box.fill(text); box.press("Enter")
def pill(who, message, emoji): return message.locator("button[aria-pressed]", has_text=emoji)
def seen(who, locator, seconds=20): return who.wait(lambda: locator.count() == 1, seconds)

with sync_playwright() as p:
    browser = p.chromium.launch()
    alice, bob = Person(browser, "alice"), Person(browser, "bob")
    alice.open("general"); bob.open("general")
    write(bob, f"root {MARK}")
    root, roots = room(alice, f"root {MARK}").first, room(bob, f"root {MARK}").first
    ok["the first message arrives"] = alice.sees(f"root {MARK}")

    tool(alice, root, "React")
    picker = alice.f.get_by_role("dialog", name="Emoji")
    ok["React opens the emoji picker"] = seen(alice, picker, 5)
    alice.page.screenshot(path="/out/threads-picker.png")
    picker.get_by_role("button", name="+1", exact=True).first.click()
    ok["the reaction shows, as one's own"] = alice.wait(lambda: pill(alice, root, "👍").get_attribute("aria-pressed") == "true" and "1" in pill(alice, root, "👍").inner_text())
    ok["and reaches the other"] = bob.wait(lambda: pill(bob, roots, "👍").count() == 1)
    pill(bob, roots, "👍").click()
    ok["a press adds to it"] = alice.wait(lambda: "2" in pill(alice, root, "👍").inner_text())
    pill(alice, root, "👍").click()
    ok["and a second press takes one's own away"] = bob.wait(lambda: "1" in pill(bob, roots, "👍").inner_text()) and alice.wait(lambda: pill(alice, root, "👍").get_attribute("aria-pressed") == "false")

    tool(alice, root, "Reply")
    ok["Reply says whom one answers"] = alice.wait(lambda: "Bob Test" in alice.f.locator("[data-testid=replying]").inner_text(), 5)
    write(alice, f"answer {MARK}")
    answer = room(bob, f"answer {MARK}")
    ok["the answer quotes the message"] = bob.wait(lambda: answer.count() == 1 and f"root {MARK}" in answer.inner_text())
    ok["and the box is plain again"] = alice.f.locator("[data-testid=replying]").count() == 0
    for i in range(1, 25): write(bob, f"filler {i:02d} {MARK}")
    ok["fillers arrive"] = alice.sees(f"filler 24 {MARK}", 60)
    room(alice, f"answer {MARK}").locator("button", has_text=f"root {MARK}").click()
    ok["the quote leads to the message"] = alice.wait(lambda: alice.in_view(room(alice, f"root {MARK}").first), 10)
    alice.f.get_by_role("button", name="Jump to present").click()
    ok["and back"] = alice.wait(alice.at_bottom, 10)

    # A thread
    root = room(alice, f"root {MARK}").first
    root.scroll_into_view_if_needed(); tool(alice, root, "Reply in a thread")
    ok["a thread opens beside the room"] = seen(alice, pane(alice), 10) and seen(alice, threaded(alice, f"root {MARK}"), 10)
    ok["starting at the top"] = alice.wait(lambda: threaded(alice, f"root {MARK}").bounding_box()["y"] - pane(alice).bounding_box()["y"] < 100, 5)
    ok["with its own address"] = alice.wait(lambda: "/t/" in alice.page.url, 5)
    write(alice, f"in thread {MARK}", "aside")
    ok["the answer is in the thread"] = seen(alice, threaded(alice, f"in thread {MARK}"))
    ok["counted there"] = alice.wait(lambda: "1 reply" in pane(alice).inner_text(), 10)
    ok["not in the room, which counts it"] = alice.wait(lambda: room(alice, f"in thread {MARK}").count() == 0 and "1 reply" in room(alice, f"root {MARK}").first.inner_text(), 10)
    count = room(bob, f"root {MARK}").first.get_by_role("button", name=re.compile("1 reply"))
    ok["the other sees the count"] = seen(bob, count)
    count.scroll_into_view_if_needed(); count.click()
    ok["and opens the thread from it"] = seen(bob, threaded(bob, f"in thread {MARK}"))
    pane(bob).locator("textarea").press_sequentially("thinking", delay=40)
    ok["typing shows in the thread"] = alice.wait(lambda: "Bob Test is typing" in pane(alice).locator("[data-testid=typing]").inner_text(), 10)
    ok["not in the room"] = "typing" not in alice.f.locator("section [data-testid=typing]").inner_text()
    write(bob, f"thread back {MARK}", "aside")
    ok["answers arrive live"] = seen(alice, threaded(alice, f"thread back {MARK}")) and alice.wait(lambda: "2 replies" in pane(alice).inner_text(), 10)
    pane(alice).get_by_role("checkbox").click()
    write(alice, f"to both {MARK}", "aside")
    ok["also sent to the room"] = seen(bob, room(bob, f"to both {MARK}")) and seen(bob, threaded(bob, f"to both {MARK}"))
    ok["where it says it answered a thread"] = "replied in a thread" in room(bob, f"to both {MARK}").inner_text()
    follow = pane(alice).locator("button[aria-label='Stop following'], button[aria-label='Follow']")
    was = follow.get_attribute("aria-label"); follow.click()
    ok["following can be changed"] = alice.wait(lambda: follow.get_attribute("aria-label") != was, 5)
    alice.page.wait_for_timeout(1500)
    follow.click()
    ok["and changed back"] = alice.wait(lambda: follow.get_attribute("aria-label") == was, 5)
    alice.page.screenshot(path="/out/threads-light.png")
    thread_path = alice.page.url.split("/apps/chat")[1]
    pane(alice).get_by_role("button", name="Close the thread").click()
    ok["the thread closes"] = alice.wait(lambda: pane(alice).count() == 0 and "/t/" not in alice.page.url, 10)

    # Editing and deleting
    mine = room(alice, f"answer {MARK}")
    mine.scroll_into_view_if_needed(); menu(alice, mine, "Edit")
    editor = alice.f.locator("section textarea[aria-label='Edit the message']")
    ok["Edit shows the text"] = seen(alice, editor, 5) and editor.input_value() == f"answer {MARK}"
    editor.press("Escape")
    ok["Escape leaves it as it was"] = alice.wait(lambda: editor.count() == 0, 5) and seen(alice, room(alice, f"answer {MARK}"))
    menu(alice, room(alice, f"answer {MARK}"), "Edit")
    editor.fill(f"better answer {MARK}"); editor.press("Enter")
    ok["the change is saved"] = alice.wait(lambda: editor.count() == 0 and room(alice, f"better answer {MARK}").count() == 1)
    ok["and says it was edited, for both"] = bob.wait(lambda: "(edited)" in room(bob, f"better answer {MARK}").inner_text())
    edited = room(bob, f"better answer {MARK}")
    ok["beside the text"] = abs(edited.get_by_text("(edited)").bounding_box()["y"] - edited.locator(".chat-body p").bounding_box()["y"]) < 8
    theirs = room(bob, f"better answer {MARK}"); theirs.scroll_into_view_if_needed(); theirs.hover()
    ok["others get no Edit or Delete"] = theirs.get_by_role("button", name="React").count() == 1 and theirs.get_by_role("button", name="More").count() == 0
    mine = room(alice, f"better answer {MARK}"); mine.scroll_into_view_if_needed()
    key = mine.get_attribute("data-message")
    menu(alice, mine, "Delete")
    sure = alice.page.get_by_role("button", name="Delete", exact=True)
    ok["Delete asks first"] = seen(alice, sure, 10)
    alice.page.screenshot(path="/out/threads-delete.png")
    sure.click()
    ok["and removes it for both"] = alice.wait(lambda: room(alice, f"better answer {MARK}").count() == 0) and bob.wait(lambda: room(bob, f"better answer {MARK}").count() == 0)

    # Suggestions and pickers
    box = alice.f.locator("section textarea").last
    box.fill(""); box.press_sequentially("@bo", delay=60)
    offered = alice.f.get_by_role("listbox", name="Suggestions")
    ok["@ offers the room's people"] = seen(alice, offered.get_by_role("option", name=re.compile("@bob")), 10)
    alice.page.screenshot(path="/out/threads-mention.png")
    box.press("Enter")
    ok["Enter takes one, without sending"] = alice.wait(lambda: box.input_value() == "@bob ", 5)
    box.press_sequentially("look :tada", delay=60)
    ok[": offers emoji"] = seen(alice, offered.get_by_role("option", name=re.compile(":tada:")), 10)
    box.press("Tab")
    ok["Tab takes it"] = alice.wait(lambda: box.input_value() == "@bob look 🎉 ", 5)
    alice.f.locator("section").get_by_role("button", name="Emoji").click()
    picker = alice.f.get_by_role("dialog", name="Emoji")
    picker.get_by_role("searchbox").fill("rocket"); picker.get_by_role("searchbox").press("Enter")
    ok["the picker adds an emoji at the cursor"] = alice.wait(lambda: box.input_value() == "@bob look 🎉 🚀", 5)
    alice.f.locator("section").get_by_role("button", name="Insert a time").click()
    alice.f.get_by_role("dialog", name="Insert a time").get_by_role("button", name="Insert").click()
    ok["and a time"] = alice.wait(lambda: re.search(r" <t:\d+:F> $", box.input_value()) is not None, 5)
    box.press_sequentially(MARK); box.press("Enter")
    named = room(bob, f"look 🎉 🚀")  .filter(has_text=MARK)
    ok["the named one sees the name marked"] = seen(bob, named) and named.locator(".chat-mention", has_text="@bob").count() == 1
    ok["and the time in words"] = named.locator("time.chat-time").count() == 1 and "<t:" not in named.inner_text()
    bob.page.screenshot(path="/out/threads-mentioned.png")

    dark = Person(browser, "alice", scheme="dark", path=thread_path)
    ok["an address opens its thread"] = dark.wait(lambda: threaded(dark, f"thread back {MARK}").count() == 1, 30)
    dark.page.wait_for_timeout(2000); dark.page.screenshot(path="/out/threads-dark.png")
    phone = Person(browser, "alice", size=(390, 844), phone=True, path=thread_path)
    ok["phone: the thread alone"] = phone.wait(lambda: threaded(phone, f"thread back {MARK}").count() == 1 and phone.f.locator("section").count() == 0, 30)
    ok["phone: nothing overflows"] = phone.f.evaluate("() => document.documentElement.scrollWidth <= window.innerWidth + 1")
    phone.page.wait_for_timeout(2000)
    ok["phone: the thread's buttons are drawn"] = pane(phone).get_by_role("button", name="Back").locator("svg").count() == 1
    phone.page.screenshot(path="/out/threads-phone.png")
    pane(phone).get_by_role("button", name="Back").tap()
    ok["phone: Back returns to the room"] = phone.wait(lambda: phone.f.locator("section textarea").count() == 1 and pane(phone).count() == 0, 15)
    message = room(phone, f"filler 24 {MARK}"); message.tap()
    ok["phone: a tap shows a message's buttons"] = phone.wait(lambda: message.get_by_role("button", name="React").count() == 1, 5)
    phone.page.screenshot(path="/out/threads-phone-actions.png")

    ok["a room with slow mode"] = ask(alice.page, "slow") and alice.wait(lambda: alice.row("slow-check").count() == 1, 30)
    alice.open("slow-check")
    alice.send(f"slow one {MARK}")
    waits = alice.f.locator("section [data-testid=composer] [role=status]", has_text=re.compile(r"Slow mode: \d+ s"))
    ok["slow mode says how long to wait"] = alice.wait(lambda: alice.messages(f"slow one {MARK}").count() == 1 and waits.count() == 1, 15)
    left = lambda: int(re.search(r"(\d+) s", waits.inner_text())[1])
    first = left()
    alice.box().fill(f"slow two {MARK}"); alice.box().press("Enter")
    ok["nothing is sent meanwhile, and the text stays"] = alice.f.locator("section").get_by_role("button", name="Send", exact=True).is_disabled() and alice.box().input_value() == f"slow two {MARK}"
    alice.page.screenshot(path="/out/threads-slow.png")
    ok["the wait counts down"] = alice.wait(lambda: waits.count() == 1 and left() < first, 5)
    ok["then it can be sent"] = alice.wait(lambda: waits.count() == 0, 20)
    alice.box().press("Enter")
    ok["and is"] = alice.sees(f"slow two {MARK}")
    ok["slow mode is taken off again"] = ask(alice.page, "slow_off")
    browser.close()

finish()
