"""Members, profiles, pins, a room's notice and invitations (M3), as alice, who may do all
of it in the room "people-check", and bob, who is invited. run_chat_talk.sh runs it."""
import re, sys
sys.path.insert(0, "/tests")
from chat_browser import *
from playwright.sync_api import sync_playwright

ROOM = "people-check"

def button(who, name): return who.f.get_by_role("button", name=name, exact=True)
def panel(who, name): return who.f.locator(f"aside[aria-label='{name}']")
def banner(who): return who.f.locator("[data-testid=notice]")
def item(who, name): return who.f.get_by_role("menuitem", name=name, exact=True)
def menu(who, name):
    button(who, "Room").click()
    item(who, name).click()
def act(who, text, name):
    message = who.messages(text).first
    message.hover()
    message.get_by_role("button", name="More", exact=True).click()
    item(who, name).click()
def sure(who, name):
    found = who.page.get_by_role("button", name=name, exact=True)
    who.wait(lambda: found.count() == 1, 10); found.click()
def fits(who): return who.f.evaluate("() => document.documentElement.scrollWidth <= window.innerWidth + 1")
def drawn(who):
    """Icons beyond the app's own come a few seconds after a page loads."""
    return who.wait(lambda: who.f.evaluate("() => [...document.querySelectorAll('header button, aside button')].every(b => b.textContent.trim() || b.querySelector('svg path'))"), 20)

with sync_playwright() as p:
    browser = p.chromium.launch()
    alice, bob = Person(browser, "alice"), Person(browser, "bob")
    try:
        ok["the room is set up"] = ask(alice.page, "people") and alice.wait(lambda: alice.row(ROOM).count() == 1, 40)
        alice.open(ROOM)

        # Pins
        alice.send(f"keep this {MARK}"); alice.sees(f"keep this {MARK}")
        alice.wait(lambda: alice.messages(f"keep this {MARK}").first.get_attribute("data-message").startswith("E"), 15)
        act(alice, f"keep this {MARK}", "Pin")
        button(alice, "Pinned messages").or_(button(alice, "Pinned messages (new)")).click()
        pins = panel(alice, "Pinned messages")
        ok["a pinned message is listed beside the room"] = alice.wait(lambda: pins.locator("[data-pin]", has_text=f"keep this {MARK}").count() == 1, 20)
        ok["with its own address"] = alice.page.url.endswith("/pins")
        drawn(alice); alice.page.screenshot(path="/out/people-pins.png")
        for n in range(14): alice.send(f"filler {n:02d} {MARK}")
        alice.sees(f"filler 13 {MARK}")
        alice.wait(lambda: alice.f.locator("section [role=status]", has_text="Sending").count() == 0, 30)
        pins.locator("[data-pin]", has_text=f"keep this {MARK}").get_by_role("button").first.click()
        said = alice.f.locator("[data-message]", has_text=re.compile(rf"filler \d\d {MARK}")).all_inner_texts()   # the room keeps earlier runs'
        print("order:", [re.search(r"filler (\d\d)", t)[1] for t in said])
        ok["messages written quickly arrive in order"] = [re.search(r"filler (\d\d)", t)[1] for t in said] == [f"{n:02d}" for n in range(14)]
        ok["a press shows it in its place"] = alice.wait(lambda: alice.in_view(alice.messages(f"keep this {MARK}").first), 15)
        ok["the list stays beside it"] = pins.count() == 1 and "/m/" in alice.page.url

        # A notice
        menu(alice, "Room notice")
        notice = panel(alice, "Room notice")
        ok["a room without a notice offers to write one"] = alice.wait(lambda: notice.get_by_role("button", name="Write one").count() == 1, 15)
        notice.get_by_role("button", name="Write one").click()
        notice.get_by_label("Notice", exact=True).fill(f"**Read first** {MARK}")
        notice.get_by_role("button", name="Announce").click()
        ok["an announced notice shows under the header"] = alice.wait(lambda: banner(alice).locator("strong", has_text="Read first").count() == 1, 20)
        drawn(alice); alice.page.screenshot(path="/out/people-notice.png")
        button(alice, "Dismiss the notice").click()
        ok["it can be dismissed"] = alice.wait(lambda: banner(alice).count() == 0, 5)
        notice.get_by_role("button", name="Edit notice").click()
        notice.get_by_label("Notice", exact=True).fill(f"**Read first** corrected {MARK}")
        notice.get_by_role("button", name="Update").click()
        ok["a correction doesn't bring it back"] = alice.wait(lambda: notice.locator("article", has_text="corrected").count() == 1, 20) and not alice.wait(lambda: banner(alice).count() == 1, 4)
        notice.get_by_role("button", name="Edit notice").click()
        notice.get_by_label("Notice", exact=True).fill(f"**Read first** again {MARK}")
        notice.get_by_role("button", name="Announce").click()
        ok["announced again, it is back"] = alice.wait(lambda: banner(alice).filter(has_text="again").count() == 1, 20)

        # An invitation
        menu(alice, "Invite people")
        invite = panel(alice, f"Invite to #{ROOM}")
        invite.get_by_role("searchbox").fill("bob")
        invite.get_by_role("checkbox", name=re.compile("Choose Bob")).click()
        drawn(alice); alice.page.screenshot(path="/out/people-invite.png")
        invite.get_by_role("button", name="Invite", exact=True).click()
        ok["the invitation is sent"] = alice.wait(lambda: invite.count() == 0, 20)
        ok["the invited sees the room in the menu"] = bob.wait(lambda: bob.row(ROOM).count() == 1, 30)
        bob.row(ROOM).click()
        accept = button(bob, "Accept invitation")
        ok["which opens on the invitation"] = bob.wait(lambda: accept.count() == 1 and bob.f.get_by_text(re.compile("Alice Test invited you")).count() == 1, 20) and bob.f.locator("section textarea").count() == 0
        drawn(bob); bob.page.screenshot(path="/out/people-invitation.png")
        accept.click()
        ok["accepting opens the room"] = bob.sees(f"keep this {MARK}", 30)
        ok["with its notice"] = bob.wait(lambda: banner(bob).filter(has_text="again").count() == 1, 20)
        ok["and a mark on pins not yet seen"] = bob.wait(lambda: bob.f.locator("[data-testid=new-pins]").count() == 1, 20)
        button(bob, "Pinned messages (new)").click()
        ok["gone once looked at"] = bob.wait(lambda: panel(bob, "Pinned messages").locator("[data-pin]").count() == 1 and bob.f.locator("[data-testid=new-pins]").count() == 0, 15)
        ok["one who may not pin gets no Unpin"] = panel(bob, "Pinned messages").get_by_role("button", name="Unpin").count() == 0
        menu(bob, "Room notice")
        ok["nor an editor of the notice"] = bob.wait(lambda: panel(bob, "Room notice").locator("article").count() == 1, 15) and panel(bob, "Room notice").get_by_role("button", name="Edit notice").count() == 0
        button(bob, "Room").click()
        ok["nor Invite"] = item(bob, "Invite people").count() == 0
        bob.page.keyboard.press("Escape")

        # Unpin
        button(alice, "Pinned messages").or_(button(alice, "Pinned messages (new)")).click()
        panel(alice, "Pinned messages").get_by_role("button", name="Unpin").click()
        ok["unpinning empties the list"] = alice.wait(lambda: panel(alice, "Pinned messages").get_by_text("Nothing is pinned").count() == 1, 20)

        # Members and profiles
        button(alice, "Members").click()
        members = alice.f.locator("aside[aria-label^=Members]")
        ok["members, the online ones first"] = alice.wait(lambda: members.locator("section[aria-label=Online] [data-member]").count() == 2, 30)
        members.get_by_role("searchbox").fill("bo")
        ok["and searchable"] = alice.wait(lambda: members.locator("[data-member]").count() == 1, 10)
        drawn(alice); alice.page.screenshot(path="/out/people-members.png")
        members.locator("[data-member=bob]").click()
        profile = alice.f.locator("[data-profile=bob]")
        ok["a press shows the profile"] = alice.wait(lambda: profile.count() == 1 and profile.get_by_text("@bob").count() == 1, 20)
        drawn(alice); alice.page.screenshot(path="/out/people-profile.png")
        button(alice, "Back").click()
        ok["and back to the members"] = alice.wait(lambda: members.count() == 1, 10)
        button(alice, "Close").click()
        bob.send(f"hello from bob {MARK}"); alice.sees(f"hello from bob {MARK}")
        alice.messages(f"hello from bob {MARK}").first.get_by_role("button", name="Bob Test", exact=True).click()
        ok["a writer's name opens the profile too"] = alice.wait(lambda: profile.count() == 1, 20)
        profile.get_by_role("button", name="Message", exact=True).click()
        ok["Message starts the direct message"] = alice.wait(lambda: "/dm/" in alice.page.url or alice.f.locator("h1", has_text="Bob Test").count() == 1, 20)
        button(alice, "Profile").click()
        ok["a direct message offers the other's profile"] = alice.wait(lambda: profile.count() == 1, 20)

        # Phone and dark
        phone = Person(browser, "alice", size=(390, 844), phone=True)
        phone.open(ROOM)
        button(phone, "Members").tap()
        ok["phone: members take the room's place"] = phone.wait(lambda: phone.f.locator("aside[aria-label^=Members] [data-member]").count() >= 2 and phone.f.locator("section textarea").count() == 0, 30) and fits(phone)
        drawn(phone); phone.page.screenshot(path="/out/people-phone-members.png")
        button(phone, "Back").tap()
        ok["phone: and back"] = phone.wait(lambda: phone.f.locator("section textarea").count() == 1, 10) and fits(phone)
        drawn(phone); phone.page.screenshot(path="/out/people-phone-room.png")
        dark = Person(browser, "alice", scheme="dark")
        dark.open(ROOM)
        button(dark, "Members").click()
        dark.wait(lambda: dark.f.locator("[data-member]").count() >= 2, 30)
        drawn(dark); dark.page.screenshot(path="/out/people-dark.png")

        # Declining
        bob.open(ROOM)
        menu(bob, "Leave room"); sure(bob, "Leave")
        bob.wait(lambda: bob.row(ROOM).count() == 0, 20)
        alice.open(ROOM)
        menu(alice, "Invite people")
        invite.get_by_role("searchbox").fill("bob")
        alice.wait(lambda: invite.get_by_role("checkbox", name=re.compile("Choose Bob")).count() == 1, 30)
        invite.get_by_role("checkbox", name=re.compile("Choose Bob")).click()
        invite.get_by_role("button", name="Invite", exact=True).click()
        bob.wait(lambda: bob.row(ROOM).count() == 1, 30); bob.row(ROOM).click()
        button(bob, "Decline").click(); sure(bob, "Decline")
        ok["declining takes the invitation away"] = bob.wait(lambda: button(bob, "Accept invitation").count() == 0, 20)
    finally:
        ask(alice.page, "people_off")
    browser.close()
finish()
