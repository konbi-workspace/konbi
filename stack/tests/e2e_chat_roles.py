"""Administration of roles, members, permissions and suspensions (M5), as bob, an admin
for this check, watched by alice: a role is made, filled, given a permission, moved and
deleted; alice's account shows why she may; she is removed from the room "admin-check"
and let back; her account is deactivated and reactivated. run_chat_talk.sh runs it."""
import sys
sys.path.insert(0, "/tests")
from chat_browser import *
from playwright.sync_api import sync_playwright

ROOM = "admin-check"
HANDLE, ROLE, SECOND = f"admin-check-{MARK}", f"Checkers {MARK}", f"Seconds {MARK}"

def button(who, name): return who.f.get_by_role("button", name=name, exact=True)
def tab(where, name): return where.get_by_role("tab", name=name, exact=True)
def page_tab(who, name): return tab(who.f.get_by_role("tablist", name="Administration"), name)
def panel(who, name): return who.f.locator(f"aside[aria-label='{name}']")
def side(who): return who.f.locator("aside").last
def item(who, name): return who.f.get_by_role("menuitem", name=name, exact=True)
def listing(who, label): return who.f.get_by_role("list", name=label, exact=True)
def line(who, label, text): return listing(who, label).get_by_role("listitem").filter(has_text=text)
def titles(who, label): return [t.split("\n")[0].strip() for t in listing(who, label).get_by_role("listitem").all_inner_texts()]
def only(who, name): return listing(who, "Members").get_by_role("listitem").count() == 1 and line(who, "Members", name).count() == 1
def powers(who): return who.f.locator("[data-testid=powers]")
def field(where, name): return where.get_by_label(name, exact=True)
def press(where, name): where.get_by_role("button", name=name, exact=True).first.click()
def switch(where, name): return where.get_by_role("switch", name=name, exact=True)
def on(where, name): return switch(where, name).get_attribute("aria-checked") == "true"
def sure(who, name):
    found = who.page.get_by_role("button", name=name, exact=True)
    who.wait(lambda: found.count() == 1, 10); found.click()
def fits(who): return who.f.evaluate("() => document.documentElement.scrollWidth <= window.innerWidth + 1")
def drawn(who):
    """Icons beyond the app's own come a few seconds after a page loads."""
    return who.wait(lambda: who.f.evaluate("() => [...document.querySelectorAll('header button, aside button, [role=list] button')].every(b => b.textContent.trim() || b.querySelector('svg path'))"), 20)
def shot(who, name): drawn(who); who.page.screenshot(path=f"/out/{name}.png")
def explained(who, permission): return side(who).locator(f"[data-testid=explanations] [data-permission='{permission}']")
def powers_on(who):
    press(powers(who), "Turn on"); sure(who, "Turn on")
    return who.wait(lambda: powers(who).get_attribute("data-on") == "true", 30)

with sync_playwright() as p:
    browser = p.chromium.launch()
    alice = Person(browser, "alice")
    try:
        ok["the room is ready and bob an admin"] = ask(alice.page, "roles_on")
        bob = Person(browser, "bob", path="/admin")
        ok["no tabs while powers are off"] = bob.wait(lambda: "powers are off" in powers(bob).inner_text(), 30) and bob.f.get_by_role("tablist", name="Administration").count() == 0
        ok["powers on"] = powers_on(bob)
        # System is the owners'.
        admins = ["Rooms", "Roles", "Members", "Moderation", "Bots", "Invites", "Server", "Events", "Jobs"]
        ok["an admin's sections"] = bob.wait(lambda: [t.strip() for t in bob.f.get_by_role("tablist", name="Administration").get_by_role("tab").all_inner_texts()] == admins, 30)

        # ---- a role ----
        page_tab(bob, "Roles").click()
        ok["roles from owner to everyone"] = bob.wait(lambda: len(titles(bob, "Roles")) >= 4 and titles(bob, "Roles")[0] == "Owner" and titles(bob, "Roles")[-1] == "Everyone", 30)
        button(bob, "New role").click()
        new = panel(bob, "New role")
        field(new, "Name").fill(ROLE); field(new, "Handle").fill("Not A Handle")
        ok["a handle is checked"] = new.get_by_role("button", name="Create role").is_disabled() and new.get_by_role("alert").count() == 1
        field(new, "Handle").fill(HANDLE); press(new, "Create role")
        ok["a role is made and opened"] = bob.wait(lambda: panel(bob, ROLE).count() == 1 and line(bob, "Roles", ROLE).count() == 1, 30)
        role = panel(bob, ROLE)
        field(role, "Description").fill("For checks"); switch(role, "May be mentioned").click(); press(role, "Save")
        ok["and changed"] = bob.wait(lambda: "For checks" in line(bob, "Roles", ROLE).inner_text() and on(panel(bob, ROLE), "May be mentioned") and panel(bob, ROLE).get_by_role("button", name="Save", exact=True).is_disabled(), 30)
        role = panel(bob, ROLE)
        tab(role, "Members").click()
        bob.wait(lambda: role.get_by_label("Add someone").count() == 1, 20)
        role.get_by_label("Add someone").fill("Alice")
        found = role.locator("[data-testid=found] [data-member=alice]")
        bob.wait(lambda: found.count() == 1, 20); press(found, "Add")
        ok["alice is given it"] = bob.wait(lambda: role.locator("[data-testid=members] [data-member=alice]").count() == 1, 30)
        ok["and the list counts her"] = bob.wait(lambda: "1 member" in line(bob, "Roles", ROLE).inner_text(), 20)

        tab(role, "Permissions").click()
        bob.wait(lambda: role.get_by_label("Where", exact=True).count() == 1, 30)
        field(role, "Where").select_option(label="Room: #general")
        pin = field(role, "Pin messages")
        ok["permissions at one room"] = bob.wait(lambda: pin.count() == 1 and pin.input_value() == "neutral" and field(role, "Create rooms").count() == 0, 20)
        pin.select_option("allow")
        ok["one is allowed there"] = bob.wait(lambda: field(role, "Pin messages").input_value() == "allow" and field(role, "Pin messages").is_enabled(), 30)
        role.get_by_label("Find a permission").fill("pin mess")
        ok["found by name"] = bob.wait(lambda: role.locator("[data-permission]").count() == 1, 10)
        shot(bob, "roles-permissions")

        # ---- order ----
        button(bob, "New role").click()
        new = panel(bob, "New role")
        field(new, "Name").fill(SECOND); field(new, "Handle").fill(f"{HANDLE}-2"); press(new, "Create role")
        bob.wait(lambda: line(bob, "Roles", SECOND).count() == 1 and panel(bob, SECOND).count() == 1, 30)
        before = titles(bob, "Roles")
        upper, lower = sorted((ROLE, SECOND), key=before.index)
        button(bob, f"Actions for {lower}").click(); item(bob, "Move up").click()
        ok["a role moves up"] = bob.wait(lambda: titles(bob, "Roles").index(lower) == before.index(lower) - 1, 30)
        ok["among the custom ones"] = titles(bob, "Roles")[0] == "Owner" and titles(bob, "Roles")[-1] == "Everyone"
        shot(bob, "roles")
        line(bob, "Roles", "Owner").click()
        owner = panel(bob, "Owner")
        bob.wait(lambda: tab(owner, "Permissions").count() == 1, 20); tab(owner, "Permissions").click()
        ok["the owner's are fixed"] = bob.wait(lambda: owner.get_by_text("Owners may do everything").count() == 1 and field(owner, "Where").count() == 1 and owner.locator("[data-permission] select").first.is_disabled(), 30)

        # ---- a member, and why ----
        page_tab(bob, "Members").click()
        bob.f.get_by_label("Search members").fill("alice")
        ok["members are searched"] = bob.wait(lambda: only(bob, "Alice Test"), 30)
        ok["with the role's name beside her"] = bob.wait(lambda: ROLE in line(bob, "Members", "Alice Test").inner_text(), 10)
        line(bob, "Members", "Alice Test").click()
        account = panel(bob, "Account")
        ok["her account, with the role"] = bob.wait(lambda: switch(account, ROLE).count() == 1 and on(account, ROLE), 30)
        shot(bob, "member-account")
        tab(account, "Why").click()
        bob.wait(lambda: field(account, "Where").count() == 1, 20)
        field(account, "Where").select_option(label="Room: #general")
        ok["why: allowed by the role"] = bob.wait(lambda: explained(bob, "message.pin").get_attribute("data-state") == "allow" and ROLE in explained(bob, "message.pin").inner_text(), 30)
        explained(bob, "message.pin").get_by_role("button").click()
        ok["with every rule looked at"] = bob.wait(lambda: ROLE in explained(bob, "message.pin").locator("[data-testid=trace]").inner_text(), 10)
        tab(account, "Permissions").click()
        bob.wait(lambda: field(account, "Where").count() == 1 and field(account, "React to messages").count() == 1, 30)
        field(account, "Where").select_option(label="Room: #general")
        bob.wait(lambda: field(account, "React to messages").input_value() == "neutral", 20)
        field(account, "React to messages").select_option("deny")
        ok["a permission of her own"] = bob.wait(lambda: field(account, "React to messages").input_value() == "deny" and field(account, "React to messages").is_enabled(), 30)
        tab(account, "Why").click()
        bob.wait(lambda: field(account, "Where").count() == 1, 20); field(account, "Where").select_option(label="Room: #general")
        ok["why: denied for her"] = bob.wait(lambda: explained(bob, "message.react").get_attribute("data-state") == "deny" and "Set for this person" in explained(bob, "message.react").inner_text(), 30)
        shot(bob, "member-why")
        tab(account, "Permissions").click()
        bob.wait(lambda: field(account, "Where").count() == 1, 20); field(account, "Where").select_option(label="Room: #general")
        bob.wait(lambda: field(account, "React to messages").input_value() == "deny", 30)
        field(account, "React to messages").select_option("neutral")
        ok["and unset again"] = bob.wait(lambda: field(account, "React to messages").input_value() == "neutral" and field(account, "React to messages").is_enabled(), 30)
        tab(account, "Account").click()
        bob.wait(lambda: switch(account, ROLE).count() == 1 and switch(account, ROLE).is_enabled(), 20); switch(account, ROLE).click()
        ok["the role is taken from the account"] = bob.wait(lambda: not on(account, ROLE) and switch(account, ROLE).is_enabled(), 30)

        # ---- removing and letting back ----
        ok["alice sees the room"] = alice.wait(lambda: alice.row(ROOM).count() == 1, 40)
        press(account, "Remove from a room")
        removal = panel(bob, "Remove from a room")
        ok["removal, with her chosen"] = bob.wait(lambda: removal.locator("[data-member=alice]").count() == 1, 30)
        field(removal, "Room").select_option(label=f"#{ROOM}")
        ok["a reason is needed"] = removal.get_by_role("button", name="Remove", exact=True).is_disabled()
        field(removal, "Reason").fill(f"check {MARK}"); field(removal, "Keep them out").select_option(label="For a day")
        shot(bob, "removal")
        press(removal, "Remove"); sure(bob, "Remove")
        ok["listed as suspended, until a time"] = bob.wait(lambda: line(bob, "Suspensions", f"check {MARK}").count() == 1 and "Until " in line(bob, "Suspensions", f"check {MARK}").inner_text(), 30)
        ok["the room leaves her menu"] = alice.wait(lambda: alice.row(ROOM).count() == 0, 40)
        shot(bob, "moderation")
        button(bob, f"Lift the suspension of Alice Test from #{ROOM}").click()
        reason = bob.page.get_by_role("dialog").locator("input")
        bob.wait(lambda: reason.count() == 1, 10); reason.fill("check over"); sure(bob, "Lift suspension")
        ok["lifted"] = bob.wait(lambda: bob.f.get_by_text(f"check {MARK}").count() == 0, 30)

        # ---- from a room itself ----
        bob.open("general"); button(bob, "Members").click()
        bob.f.locator("aside[aria-label^=Members]").get_by_text("Alice Test").first.click()
        profile = panel(bob, "Profile")
        ok["a profile offers removing, with the powers"] = bob.wait(lambda: profile.get_by_role("button", name="Remove from room").count() == 1, 20)
        press(profile, "Remove from room")
        ok["with person and room chosen"] = bob.wait(lambda: removal.locator("[data-member=alice]").count() == 1 and field(removal, "Room").locator("option:checked").inner_text() == "#general", 30)
        press(removal, "Close")
        ok["closing returns to the room"] = bob.wait(lambda: bob.f.locator("h1", has_text="general").count() == 1, 20)

        # ---- deactivating ----
        button(bob, "Administration").click(); page_tab(bob, "Members").click()
        bob.wait(lambda: bob.f.get_by_label("Search members").count() == 1, 20); bob.f.get_by_label("Search members").fill("alice")
        bob.wait(lambda: only(bob, "Alice Test"), 30)
        line(bob, "Members", "Alice Test").click()
        account = panel(bob, "Account")
        bob.wait(lambda: account.get_by_role("button", name="Deactivate").count() == 1, 30)
        press(account, "Deactivate"); sure(bob, "Deactivate")
        ok["deactivated"] = bob.wait(lambda: "Deactivated" in line(bob, "Members", "Alice Test").inner_text() and account.get_by_role("button", name="Reactivate").count() == 1, 30)
        press(account, "Reactivate"); sure(bob, "Reactivate")
        ok["and back"] = bob.wait(lambda: "Deactivated" not in line(bob, "Members", "Alice Test").inner_text() and account.get_by_role("button", name="Deactivate").count() == 1, 30)

        # ---- dark and a phone ----
        dark = Person(browser, "bob", scheme="dark", path=f"/admin/roles/role/{HANDLE}")
        ok["dark: a role"] = dark.wait(lambda: panel(dark, ROLE).get_by_role("tab", name="Permissions").count() == 1, 40)
        tab(panel(dark, ROLE), "Permissions").click(); dark.wait(lambda: panel(dark, ROLE).locator("[data-permission]").count() > 5, 30); shot(dark, "roles-dark")
        phone = Person(browser, "bob", size=(390, 844), phone=True, path="/admin/members")
        ok["phone: the members fit"] = phone.wait(lambda: listing(phone, "Members").get_by_role("listitem").count() >= 2, 40) and fits(phone)
        shot(phone, "members-phone")
        line(phone, "Members", "Alice Test").tap()
        ok["phone: an account takes the list's place, and fits"] = phone.wait(lambda: switch(panel(phone, "Account"), ROLE).count() == 1 and listing(phone, "Members").count() == 0, 30) and fits(phone)
        tab(panel(phone, "Account"), "Why").tap()
        ok["phone: why fits"] = phone.wait(lambda: explained(phone, "message.post").count() == 1, 30) and fits(phone)
        shot(phone, "why-phone")

        # ---- deleting, and off again ----
        page_tab(bob, "Roles").click()
        for name in (ROLE, SECOND):
            bob.wait(lambda: line(bob, "Roles", name).count() == 1, 20); line(bob, "Roles", name).click()
            role = panel(bob, name)
            bob.wait(lambda: role.get_by_role("button", name="Delete role").count() == 1, 20)
            press(role, "Delete role"); sure(bob, "Delete")
            ok[f"{name.split()[0]} deleted"] = bob.wait(lambda: line(bob, "Roles", name).count() == 0 and panel(bob, name).count() == 0, 30)
        press(powers(bob), "Turn off")
        ok["powers off: tabs and lists go"] = bob.wait(lambda: bob.f.get_by_role("tablist", name="Administration").count() == 0 and bob.f.get_by_role("list", name="Roles").count() == 0, 30)
    except Exception as e:
        ok["the check ran to its end"] = False; print("STOPPED", str(e)[:600])
        for n, c in enumerate(browser.contexts):
            for page in c.pages: page.screenshot(path=f"/out/roles-broken-{n}.png")
    finish()
