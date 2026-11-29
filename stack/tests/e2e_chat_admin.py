"""Administration of rooms and groups (M5), as bob, an admin for this check, watched by
alice: administrator powers, groups, rooms and their members, sidebar links, order,
archiving, and what each looks like in alice's menu. The room "admin-check" is created
the first time and brought back from the archive afterwards. run_chat_talk.sh runs it."""
import sys
sys.path.insert(0, "/tests")
from chat_browser import *
from playwright.sync_api import sync_playwright

ROOM = "admin-check"
GROUP, LINK = f"Admin check {MARK}", f"Handbook {MARK}"

def button(who, name): return who.f.get_by_role("button", name=name, exact=True)
def panel(who, name): return who.f.locator(f"aside[aria-label='{name}']")
def item(who, name): return who.f.get_by_role("menuitem", name=name, exact=True)
def group(who, name=GROUP): return who.f.locator(f"section[data-group='{name}']")
def listed(who, name, within=GROUP): return group(who, within).get_by_role("listitem").filter(has_text=name)
def groups(who): return [g.get_attribute("data-group") for g in who.f.locator("section[data-group]").all()]
def entries(who): return [t.split("\n")[0].strip() for t in group(who).get_by_role("listitem").all_inner_texts()]
def powers(who): return who.f.locator("[data-testid=powers]")
def more(who, name, choice):
    button(who, name).click(); item(who, choice).click()
def sure(who, name):
    found = who.page.get_by_role("button", name=name, exact=True)
    who.wait(lambda: found.count() == 1, 10); found.click()
def field(where, name): return where.get_by_label(name, exact=True)
def press(where, name): where.get_by_role("button", name=name, exact=True).first.click()
def fits(who): return who.f.evaluate("() => document.documentElement.scrollWidth <= window.innerWidth + 1")
def has(who, name): return who.row(name).count() == 1
def drawn(who):
    """Icons beyond the app's own come a few seconds after a page loads."""
    return who.wait(lambda: who.f.evaluate("() => [...document.querySelectorAll('header button, aside button, [role=list] button')].every(b => b.textContent.trim() || b.querySelector('svg path'))"), 20)
def shot(who, name): drawn(who); who.page.screenshot(path=f"/out/{name}.png")

with sync_playwright() as p:
    browser = p.chromium.launch()
    alice = Person(browser, "alice")
    try:
        ok["bob is made an admin"] = ask(alice.page, "admin_on")
        bob = Person(browser, "bob")
        ok["alice isn't offered Administration"] = button(alice, "Administration").count() == 0
        ok["an admin is"] = bob.wait(lambda: button(bob, "Administration").count() == 1, 30)
        button(bob, "Administration").click()
        ok["with powers off to begin with"] = bob.wait(lambda: "powers are off" in powers(bob).inner_text(), 20)
        ok["and nothing to change yet"] = bob.f.locator("section[data-group]").count() == 0 and bob.f.get_by_text("Turn on administrator powers").count() == 1
        shot(bob, "admin-off")
        press(powers(bob), "Turn on")
        ok["the webmail asks first"] = bob.wait(lambda: bob.page.get_by_text("Turn on administrator powers?").count() == 1, 10)
        sure(bob, "Turn on")
        ok["powers on, until a time"] = bob.wait(lambda: powers(bob).get_attribute("data-on") == "true" and "until" in powers(bob).inner_text(), 20)
        ok["the groups are listed"] = bob.wait(lambda: bob.f.locator("section[data-group]").count() >= 1, 30)
        bob.page.wait_for_timeout(5000)                    # the live connection opens again
        ok["and stay on after the live connection returns"] = powers(bob).get_attribute("data-on") == "true" and bob.f.locator("section[data-group]").count() >= 1
        home = groups(bob)[0]

        # A group
        button(bob, "New group").click()
        new = panel(bob, "New group")
        field(new, "Name").fill(GROUP); field(new, "Description").fill("For checks of administration")
        press(new, "Create group")
        ok["a new group is listed, last"] = bob.wait(lambda: groups(bob)[-1] == GROUP, 20)

        # A room: made once, later brought back from the archive
        existed = listed(bob, ROOM, home).count() > 0 or bob.f.get_by_role("listitem").filter(has_text=ROOM).count() > 0
        if not existed:
            button(bob, f"New room in {GROUP}").click()
            new = panel(bob, "New room")
            field(new, "Name").fill(ROOM); field(new, "Description").fill("A room for checks")
            press(new, "Create room")
            ok["a new room opens its settings"] = bob.wait(lambda: panel(bob, "Room settings").get_by_label("Name", exact=True).input_value() == ROOM, 30)
            ok["and is listed in its group"] = bob.wait(lambda: listed(bob, ROOM).count() == 1, 20)
        else:
            print("(the room exists from an earlier run: creating it is not checked again)")
            bob.f.get_by_role("listitem").filter(has_text=ROOM).first.click()
            room = panel(bob, "Room settings")
            bob.wait(lambda: room.get_by_role("button", name="Restore room").count() == 1, 30)
            press(room, "Restore room")
            ok["an archived room is restored"] = bob.wait(lambda: panel(bob, "Room settings").get_by_role("button", name="Archive room").count() == 1, 30)
            field(panel(bob, "Room settings"), "Group").select_option(label=GROUP); press(panel(bob, "Room settings"), "Save")
            ok["and moved to another group"] = bob.wait(lambda: listed(bob, ROOM).count() == 1, 30)
        room = panel(bob, "Room settings")

        # Members
        bob.wait(lambda: room.get_by_label("Add someone").count() == 1, 20)
        room.get_by_label("Add someone").fill("Alice")
        found = room.locator("[data-testid=found] [data-member=alice]")
        ok["someone to add is found by name"] = bob.wait(lambda: found.count() == 1, 20)
        press(found, "Add")
        ok["and added"] = bob.wait(lambda: room.locator("[data-testid=members] [data-member=alice]").count() == 1, 30)
        ok["the room appears in her menu, in its group"] = alice.wait(lambda: has(alice, ROOM) and alice.f.get_by_role("button", name=GROUP, exact=True).count() == 1, 40)

        # Settings
        description = f"Changed {MARK}"
        field(room, "Description").fill(description)
        room.locator("#room-slow").select_option("10")
        room.get_by_role("switch", name="Everyone is in it").click()
        press(room, "Save")
        ok["settings are saved together"] = bob.wait(lambda: room.locator("#room-slow").input_value() == "10"
            and room.get_by_role("switch", name="Everyone is in it").get_attribute("aria-checked") == "true" and room.get_by_label("Description", exact=True).input_value() == description
            and room.get_by_role("button", name="Save", exact=True).is_disabled(), 30)
        ok["and shown in the list"] = bob.wait(lambda: "Everyone" in listed(bob, ROOM).inner_text() and "10 seconds" in listed(bob, ROOM).inner_text(), 20)
        ok["a room with everyone has no removing"] = bob.wait(lambda: room.get_by_text("Everyone who may join is a member.").count() == 1 and room.get_by_role("button", name="Remove Alice Test").count() == 0, 20)
        shot(bob, "admin-room")
        room.get_by_role("switch", name="Everyone is in it").click(); press(room, "Save")
        bob.wait(lambda: room.get_by_role("button", name="Remove Alice Test").count() == 1, 30)
        press(room, "Remove Alice Test"); sure(bob, "Remove")
        ok["a member is removed"] = bob.wait(lambda: room.locator("[data-testid=members] [data-member=alice]").count() == 0, 30)
        ok["and the room leaves her menu"] = alice.wait(lambda: not has(alice, ROOM), 40)

        # A name that is taken
        taken = field(room, "Name"); taken.fill("general"); press(room, "Save")
        ok["a refusal is said, and the name kept"] = bob.wait(lambda: bob.page.get_by_text("The room couldn’t be saved.").count() >= 1, 20)
        taken.fill(ROOM)

        # A link, and the order
        more(bob, f"Group {GROUP}", "New link")
        new = panel(bob, "New link")
        field(new, "Name").fill(LINK); field(new, "Address").fill("javascript:alert(1)")
        ok["only web addresses and server paths"] = new.get_by_role("button", name="Create link").is_disabled() and new.get_by_role("alert").count() == 1
        field(new, "Address").fill("https://example.com/handbook"); press(new, "Create link")
        ok["a link is listed after the room"] = bob.wait(lambda: entries(bob) == [ROOM, LINK], 20)
        ok["and in her menu, a group of only that"] = alice.wait(lambda: has(alice, LINK), 40)
        more(bob, f"Actions for {LINK}", "Move up")
        ok["moved up"] = bob.wait(lambda: entries(bob) == [LINK, ROOM], 20)
        before = groups(bob)
        more(bob, f"Group {GROUP}", "Move up")
        ok["the group moved up"] = bob.wait(lambda: groups(bob).index(GROUP) == before.index(GROUP) - 1, 20)
        shot(bob, "admin-rooms")

        # Dark, and a phone: the same session, so the powers are on there too
        dark = Person(browser, "bob", scheme="dark", path="/admin/rooms")
        ok["dark: the list with powers on"] = dark.wait(lambda: group(dark).count() == 1, 40)
        listed(dark, ROOM).click()
        dark.wait(lambda: panel(dark, "Room settings").locator("#room-slow").count() == 1, 30); shot(dark, "admin-dark")
        phone = Person(browser, "bob", size=(390, 844), phone=True, path="/admin/rooms")
        ok["phone: the list fits"] = phone.wait(lambda: group(phone).count() == 1, 40) and fits(phone)
        shot(phone, "admin-phone")
        listed(phone, ROOM).tap()
        ok["phone: a room's settings take its place, and fit"] = phone.wait(lambda: panel(phone, "Room settings").locator("#room-slow").count() == 1 and phone.f.locator("section[data-group]").count() == 0, 30) and fits(phone)
        shot(phone, "admin-phone-room")

        # Archive
        listed(bob, ROOM).click(); room = panel(bob, "Room settings")
        bob.wait(lambda: room.get_by_role("button", name="Archive room").count() == 1, 30)
        press(room, "Archive room"); sure(bob, "Archive")
        ok["archived"] = bob.wait(lambda: "Archived" in listed(bob, ROOM).inner_text() and panel(bob, "Room settings").get_by_role("button", name="Restore room").count() == 1, 30)

        # A group goes once it is empty
        more(bob, f"Group {GROUP}", "Edit group")
        edit = panel(bob, "Group")
        ok["a group with rooms can't be deleted"] = bob.wait(lambda: edit.get_by_role("button", name="Delete group").is_disabled(), 20)
        listed(bob, ROOM).click(); room = panel(bob, "Room settings")
        bob.wait(lambda: room.get_by_label("Group", exact=True).count() == 1, 30)
        field(room, "Group").select_option(label=home); press(room, "Save")
        bob.wait(lambda: listed(bob, ROOM).count() == 0, 30)
        listed(bob, LINK).click()
        press(panel(bob, "Link"), "Delete link"); sure(bob, "Delete")
        ok["a link is deleted"] = bob.wait(lambda: group(bob).get_by_role("listitem").count() == 0, 20)
        ok["and leaves her menu"] = alice.wait(lambda: not has(alice, LINK), 40)
        more(bob, f"Group {GROUP}", "Edit group")
        press(panel(bob, "Group"), "Delete group"); sure(bob, "Delete")
        ok["an empty group is deleted"] = bob.wait(lambda: GROUP not in groups(bob) and len(groups(bob)) >= 1, 20)

        # From a room itself, and off again
        bob.open("general"); button(bob, "Room").click()
        ok["a room's menu leads to its settings"] = item(bob, "Room settings").count() == 1
        item(bob, "Room settings").click()
        ok["opened for that room"] = bob.wait(lambda: panel(bob, "Room settings").get_by_label("Name", exact=True).input_value() == "general", 30)
        press(powers(bob), "Turn off")
        ok["powers off: the list goes"] = bob.wait(lambda: "powers are off" in powers(bob).inner_text() and bob.f.locator("section[data-group]").count() == 0, 30)
        ok["and so does the room's panel's form"] = bob.wait(lambda: panel(bob, "Room settings").get_by_label("Name", exact=True).count() == 0, 30)
        bob.open("general"); button(bob, "Room").click()
        ok["and the room's menu entry"] = bob.wait(lambda: item(bob, "Notification rules").count() == 1, 10) and item(bob, "Room settings").count() == 0
    except Exception as e:
        ok["the check ran to its end"] = False; print("STOPPED", str(e)[:600])
        for n, c in enumerate(browser.contexts):
            for page in c.pages: page.screenshot(path=f"/out/admin-broken-{n}.png")
    finish()
