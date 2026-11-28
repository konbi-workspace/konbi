"""Search, the quick switcher and "next unread" (M3), as alice, with bob writing.
run_chat_talk.sh runs it."""
import random, re, string, sys
sys.path.insert(0, "/tests")
from chat_browser import *
from playwright.sync_api import sync_playwright

# A new word each run, unlike the last: search forgives a letter.
WORD = "".join(random.choices(string.ascii_lowercase, k=12))

def button(who, name): return who.f.get_by_role("button", name=name, exact=True)
def results(who): return who.f.locator("[data-result]")
def field(who): return who.f.get_by_role("searchbox", name="Search messages")
def choose(who, label, option): who.f.get_by_role("combobox", name=label, exact=True).select_option(label=option)
def switcher(who): return who.f.get_by_role("dialog", name="Quick switcher")
def to(who): return who.f.get_by_role("combobox", name="Go to a room, a person or a message")
def options(who): return switcher(who).get_by_role("option")
def title(who, name): return who.f.locator("h1", has_text=name)
def keys(who, combo):
    """Chat's keys work while Chat has the focus."""
    who.f.locator("h1").first.click()
    who.page.keyboard.press(combo)
def drawn(who):
    return who.wait(lambda: who.f.evaluate("() => [...document.querySelectorAll('header button, nav button')].every(b => b.textContent.trim() || b.querySelector('svg path'))"), 20)

with sync_playwright() as p:
    browser = p.chromium.launch()
    alice, bob = Person(browser, "alice"), Person(browser, "bob")
    bob.open("general"); alice.open("general")
    bob.send(f"{WORD} in the room"); alice.sees(f"{WORD} in the room")
    alice.send(f"{WORD} root of a thread"); bob.sees(f"{WORD} root of a thread")
    message = bob.messages(f"{WORD} root of a thread").first
    message.hover(); message.get_by_role("button", name="Reply in a thread").click()
    reply = bob.f.locator("aside[aria-label=Thread] textarea")
    reply.fill(f"{WORD} deep in the thread"); reply.press("Enter")
    alice.page.wait_for_timeout(5000)                         # for the server to index them

    # Search
    alice.row("Search").click()
    ok["Search opens from the menu"] = alice.wait(lambda: field(alice).count() == 1 and "/search" in alice.page.url, 20)
    field(alice).fill(WORD)
    ok["words find messages, those in threads too"] = alice.wait(lambda: results(alice).count() == 3, 30)
    ok["what is searched stays out of the address"] = WORD not in alice.page.url
    drawn(alice); alice.page.screenshot(path="/out/find-search.png")
    choose(alice, "Writer", "Me")
    ok["by writer"] = alice.wait(lambda: results(alice).count() == 1 and results(alice).filter(has_text="root of a thread").count() == 1, 20)
    choose(alice, "Writer", "Anyone"); choose(alice, "Conversation", "#announcements")
    ok["by conversation"] = alice.wait(lambda: alice.f.get_by_text("No message found").count() == 1, 20)
    button(alice, "Clear filters").click()
    alice.f.get_by_role("checkbox", name="With a file").click()
    ok["by having a file"] = alice.wait(lambda: alice.f.get_by_text("No message found").count() == 1, 20)
    alice.f.get_by_role("checkbox", name="With a file").click()
    alice.f.get_by_label("From date").fill("2027-01-01")
    ok["by date"] = alice.wait(lambda: alice.f.get_by_text("No message found").count() == 1, 20)
    button(alice, "Clear filters").click()
    field(alice).fill(f'"{WORD} open')
    ok["an open quotation is pointed out"] = alice.wait(lambda: alice.f.get_by_text("A quotation mark is still open.").count() == 1, 10)
    field(alice).fill(WORD)
    alice.wait(lambda: results(alice).count() == 3, 30)
    results(alice).filter(has_text="in the room").get_by_role("listitem").click()
    ok["a result opens its message"] = alice.wait(lambda: "/m/" in alice.page.url and alice.in_view(alice.messages(f"{WORD} in the room").first), 30)
    alice.row("Search").click()
    ok["and the search is still there"] = alice.wait(lambda: field(alice).input_value() == WORD and results(alice).count() == 3, 30)
    results(alice).filter(has_text="deep in the thread").get_by_role("listitem").click()
    ok["one in a thread opens the thread at it"] = alice.wait(lambda: "/t/" in alice.page.url and alice.f.locator("aside[aria-label=Thread] [data-message]", has_text="deep in the thread").count() == 1, 30)
    alice.open("announcements")
    button(alice, "Search here").click()
    ok["a room searches itself"] = alice.wait(lambda: alice.f.get_by_role("combobox", name="Conversation", exact=True).locator("option:checked").inner_text() == "#announcements", 20)

    # Quick switcher
    alice.open("announcements")
    keys(alice, "Control+k")
    ok["Ctrl K opens the switcher"] = alice.wait(lambda: switcher(alice).count() == 1 and to(alice).evaluate("e => e === document.activeElement"), 10)
    ok["with the places open lately first"] = alice.wait(lambda: switcher(alice).get_by_role("group", name="Recent").get_by_role("option").count() >= 1, 10)
    drawn(alice); alice.page.screenshot(path="/out/find-switcher.png")
    to(alice).fill("gnrl")
    alice.wait(lambda: options(alice).first.inner_text().startswith("general"), 10)
    alice.page.keyboard.press("Enter")
    ok["a few letters and Enter go there"] = alice.wait(lambda: switcher(alice).count() == 0 and title(alice, "general").count() == 1, 15)
    keys(alice, "Control+k"); to(alice).fill("#o")
    ok["# keeps to rooms"] = alice.wait(lambda: options(alice).count() >= 1 and options(alice).filter(has_text="Bob Test").count() == 0, 10)
    to(alice).fill("bob")
    options(alice).filter(has_text="Bob Test").first.click()
    ok["people one has written to open their conversation"] = alice.wait(lambda: "/dm/" in alice.page.url and title(alice, "Bob Test").count() == 1, 15)
    keys(alice, "Control+k"); to(alice).fill(f"?{WORD}")
    ok["? finds messages"] = alice.wait(lambda: options(alice).count() == 3, 30)
    drawn(alice); alice.page.screenshot(path="/out/find-switcher-messages.png")
    to(alice).press("ArrowDown"); to(alice).press("ArrowUp")
    options(alice).filter(has_text="in the room").first.click()
    ok["and opens one"] = alice.wait(lambda: "/m/" in alice.page.url and title(alice, "general").count() == 1, 30)
    keys(alice, "Control+k"); alice.page.keyboard.press("Escape")
    ok["Escape closes it"] = alice.wait(lambda: switcher(alice).count() == 0, 5)
    keys(alice, "Control+/")
    ok["Ctrl / searches the open room"] = alice.wait(lambda: "/search/in/" in alice.page.url, 10)

    # Next unread
    alice.open("announcements")
    bob.open("general"); bob.send(f"@alice next {MARK}"); bob.sees(f"next {MARK}")
    ok["a mention waits elsewhere"] = alice.wait(lambda: alice.row("general").locator("[data-count=important]").count() == 1, 30)
    keys(alice, "Alt+Shift+ArrowDown")
    ok["Alt Shift Down opens it"] = alice.wait(lambda: title(alice, "general").count() == 1 and alice.in_view(alice.messages(f"next {MARK}").first), 30)
    ok["which reads it"] = alice.wait(lambda: alice.row("general").locator("[data-count=important]").count() == 0, 30)
    for _ in range(12):
        keys(alice, "Alt+Shift+ArrowDown")
        if alice.wait(lambda: alice.page.get_by_text("No unread notifications.").count() >= 1, 3): break
    ok["until none is left"] = alice.page.get_by_text("No unread notifications.").count() >= 1

    # Phone and dark
    phone = Person(browser, "alice", size=(390, 844), phone=True)
    phone.row("Search").tap()
    field(phone).fill(WORD)
    ok["phone: search finds"] = phone.wait(lambda: results(phone).count() == 3, 30) and phone.f.get_by_role("combobox", name="Writer").count() == 0
    button(phone, "Filters").tap()
    ok["phone: filters on request"] = phone.wait(lambda: phone.f.get_by_role("combobox", name="Writer").count() == 1, 10) and phone.f.evaluate("() => document.documentElement.scrollWidth <= window.innerWidth + 1")
    drawn(phone); phone.page.screenshot(path="/out/find-phone-search.png")
    dark = Person(browser, "alice", scheme="dark")
    dark.open("general")
    keys(dark, "Control+k"); drawn(dark); dark.page.wait_for_timeout(1000); dark.page.screenshot(path="/out/find-dark-switcher.png")
    browser.close()
finish()
