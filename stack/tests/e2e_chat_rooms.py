"""Leaving, browsing and joining rooms, new direct messages, notes to self and the room
open last, in the Chat app. Run: sh tests/run_chat_talk.sh e2e_chat_rooms"""
import re, sys
from playwright.sync_api import sync_playwright
sys.path.insert(0, "/tests")
from chat_browser import D, MARK, Person, finish, ok

def title(who, text): return who.f.locator("h1", has_text=text)
def button(who, name): return who.f.get_by_role("button", name=name, exact=True)
def listed(who, name): return who.f.locator("nav button[type=button]", has_text=name)
def screen(who, name): return who.f.locator(f"section[aria-label='{name}']")
def leave(who):
    button(who, "Room").click(); who.f.get_by_role("menuitem", name="Leave room").click()
    sure = who.page.get_by_role("button", name="Leave", exact=True)
    who.wait(lambda: sure.count() == 1, 10); sure.click()

with sync_playwright() as p:
    browser = p.chromium.launch()
    alice, bob = Person(browser, "alice"), Person(browser, "bob")
    alice.open("general"); bob.open("general")
    address = alice.page.url.split("/apps/chat")[1]

    def offered():
        button(alice, "Room").click()
        alice.wait(lambda: alice.f.get_by_role("menuitem", name="Notification rules").count() == 1, 5)
        found = alice.f.get_by_role("menuitem", name="Leave room").count()
        alice.page.keyboard.press("Escape")
        return found
    ok["a room that can be left offers it"] = alice.wait(lambda: button(alice, "Room").count() == 1, 10) and offered() == 1
    alice.open("announcements")
    ok["one everybody is in does not"] = alice.wait(lambda: title(alice, "announcements").count() == 1 and button(alice, "Room").count() == 1, 5) and offered() == 0
    alice.open("general")
    leave(alice)
    ok["leaving takes the room off the menu"] = alice.wait(lambda: listed(alice, "general").count() == 0 and title(alice, "general").count() == 0, 20)
    ok["the others are told"] = bob.wait(lambda: bob.f.locator("[data-system=userLeftRoom]", has_text="Alice Test left").count() >= 1, 20)

    button(alice, "Browse rooms").click()
    ok["Browse rooms lists them"] = alice.wait(lambda: screen(alice, "Browse rooms").get_by_role("listitem").count() >= 2, 15)
    row = screen(alice, "Browse rooms").get_by_role("listitem").filter(has_text="general")
    ok["joined ones say so, the other offers Join"] = alice.wait(lambda: row.get_by_role("button", name="Join").count() == 1 and "Joined" in screen(alice, "Browse rooms").get_by_role("listitem").filter(has_text="announcements").inner_text(), 10)
    alice.page.wait_for_timeout(1500); alice.page.screenshot(path="/out/rooms-browse.png")
    screen(alice, "Browse rooms").get_by_role("searchbox").fill("gene")
    ok["the search narrows them"] = alice.wait(lambda: screen(alice, "Browse rooms").get_by_role("listitem").count() == 1, 5)
    row.get_by_role("button", name="Join").click()
    ok["Join opens the room, listed again"] = alice.wait(lambda: title(alice, "general").count() == 1 and listed(alice, "general").count() == 1, 20)
    ok["with the message box"] = alice.wait(lambda: alice.box().count() == 1, 15)

    leave(alice)
    alice.wait(lambda: listed(alice, "general").count() == 0, 20)
    alice.page.goto(f"https://mail.{D}/en/apps/chat{address}", wait_until="load"); alice.wait(alice.find, 60)
    ok["its address offers joining"] = alice.wait(lambda: alice.find() and alice.f.get_by_text("You aren’t in #general").count() == 1, 30)
    alice.page.wait_for_timeout(1500); alice.page.screenshot(path="/out/rooms-outside.png")
    narrow = Person(browser, "alice", size=(390, 844), phone=True, path=address)
    ok["phone: its address offers joining, with the menu"] = narrow.wait(lambda: narrow.find() and button(narrow, "Join").count() == 1 and button(narrow, "Menu").count() == 1, 30)
    narrow.page.wait_for_timeout(1500); narrow.page.screenshot(path="/out/rooms-phone-outside.png"); narrow.page.context.close()
    button(alice, "Join").click()
    ok["and joins from there"] = alice.wait(lambda: title(alice, "general").count() == 1 and alice.box().count() == 1, 20)
    alice.send(f"back again {MARK}")
    ok["writing works again"] = bob.sees(f"back again {MARK}")

    alice.page.goto(f"https://mail.{D}/en/apps/chat", wait_until="load"); alice.wait(alice.find, 60)
    ok["Chat opens the room open last"] = alice.wait(lambda: alice.find() and title(alice, "general").count() == 1, 30)

    button(alice, "New message").click()
    people = screen(alice, "New message")
    ok["New message lists the colleagues, not oneself or the service"] = alice.wait(lambda: people.get_by_role("listitem").filter(has_text="@bob").count() == 1 and people.get_by_role("listitem").filter(has_text=re.compile("@alice|@konbi-service")).count() == 0, 20)
    ok["Start waits for a choice"] = button(alice, "Start").is_disabled()
    people.get_by_role("searchbox").fill("bo")
    ok["the search finds a person"] = alice.wait(lambda: people.get_by_role("listitem").count() == 1, 10)
    people.get_by_role("listitem").filter(has_text="@bob").click()
    ok["the choice is named"] = alice.wait(lambda: "To Bob Test" in alice.f.locator("[data-testid=chosen]").inner_text(), 5)
    alice.page.wait_for_timeout(1500); alice.page.screenshot(path="/out/rooms-new.png")
    button(alice, "Start").click()
    ok["Start opens the direct message"] = alice.wait(lambda: title(alice, "Bob Test").count() == 1 and alice.box().count() == 1, 20)
    button(alice, "New direct message").click()
    people.get_by_role("listitem").filter(has_text="Notes to self").click()
    ok["notes to self open"] = alice.wait(lambda: title(alice, "Notes to self").count() == 1 and alice.box().count() == 1, 20)
    ok["listed while open"] = alice.wait(lambda: listed(alice, "Notes to self").count() == 1, 10)
    alice.send(f"note {MARK}")
    ok["and keep what is written"] = alice.sees(f"note {MARK}") and alice.wait(lambda: alice.f.get_by_text("Sending…").count() == 0, 10)
    alice.open("general")
    ok["and stay listed"] = alice.wait(lambda: listed(alice, "Notes to self").count() == 1, 10) and alice.open("Notes to self") and alice.sees(f"note {MARK}")

    phone = Person(browser, "alice", size=(390, 844), phone=True)
    ok["phone: the menu first"] = phone.wait(lambda: phone.f.locator("nav[aria-label=Chat]").count() == 1, 20)
    phone.page.wait_for_timeout(1500); phone.page.screenshot(path="/out/rooms-phone-menu.png")
    button(phone, "Browse rooms").tap()
    ok["phone: browsing fills the screen"] = phone.wait(lambda: screen(phone, "Browse rooms").get_by_role("listitem").count() >= 2 and phone.f.locator("nav[aria-label=Chat]").count() == 0, 15)
    button(phone, "Menu").tap()
    button(phone, "New message").tap()
    ok["phone: new message"] = phone.wait(lambda: screen(phone, "New message").get_by_role("listitem").count() >= 2, 15)
    ok["phone: nothing overflows"] = phone.f.evaluate("() => document.documentElement.scrollWidth <= window.innerWidth + 1")
    phone.page.wait_for_timeout(1500); phone.page.screenshot(path="/out/rooms-phone-new.png")
    dark = Person(browser, "alice", scheme="dark", path="/browse")
    dark.wait(lambda: screen(dark, "Browse rooms").get_by_role("listitem").count() >= 2, 20)
    dark.page.wait_for_timeout(2000); dark.page.screenshot(path="/out/rooms-dark.png")
    browser.close()

finish()
