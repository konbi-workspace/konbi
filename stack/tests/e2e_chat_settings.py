"""Chat's personal settings (M3): profile and picture, account, writing, time, and the way
there from the webmail's Settings. alice changes them, bob looks; all is put back.
run_chat_talk.sh runs it."""
import re, struct, sys, zlib, datetime
sys.path.insert(0, "/tests")
from chat_browser import *
from playwright.sync_api import sync_playwright
from zoneinfo import ZoneInfo

def png(size=96):
    row = b"\0" + b"".join(bytes((230, 80, 40) if (x // 24) % 2 else (40, 90, 200)) for x in range(size))
    def chunk(kind, data): return struct.pack(">I", len(data)) + kind + data + struct.pack(">I", zlib.crc32(kind + data))
    return b"\x89PNG\r\n\x1a\n" + chunk(b"IHDR", struct.pack(">IIBBBBB", size, size, 8, 2, 0, 0, 0)) + chunk(b"IDAT", zlib.compress(row * size)) + chunk(b"IEND", b"")

def button(who, name): return who.f.get_by_role("button", name=name, exact=True)
def tab(who, name): return who.f.get_by_role("tab", name=name, exact=True)
def on(who, name): return who.f.locator(f"[data-settings={name}]")
def field(who, name): return who.f.get_by_label(name, exact=True)
def combo(who, name): return who.f.get_by_role("combobox", name=name, exact=True)
def title(who, name): return who.f.locator("h1", has_text=name)
def picture(who): return who.f.locator("[data-testid=picture] img")
def me(who): return who.f.locator("[data-testid=me]")
def fits(who): return who.f.evaluate("() => document.documentElement.scrollWidth <= window.innerWidth + 1")
def drawn(who):
    return who.wait(lambda: who.f.evaluate("() => [...document.querySelectorAll('svg')].every((s) => s.childElementCount > 0)"), 30)
def app(who, path):
    """Goes to one of Chat's own addresses."""
    who.page.goto(f"https://mail.{D}/en/apps/chat{path}", wait_until="load")
    who.wait(who.find, 60)
    who.wait(lambda: who.f.locator("[data-testid=chat]").count() == 1, 30)
def switch(who, on):
    """Sets "Show your local time", whatever it was, and waits for the answer."""
    share = who.f.get_by_role("switch", name="Show your local time")
    who.wait(lambda: share.is_enabled(), 15)
    if (share.get_attribute("aria-checked") == "true") != on: share.click()
    who.page.wait_for_timeout(1500)
    return who.wait(lambda: share.get_attribute("aria-checked") == str(on).lower(), 15)
def settings(who, name=None):
    button(who, "Settings").click()
    who.wait(lambda: on(who, "profile").count() == 1, 20)
    if name: tab(who, name).click()
def profile_of_alice(who):
    who.open("Alice Test")
    button(who, "Profile").click() if who.f.locator("[data-profile=alice]").count() == 0 else None
    return who.wait(lambda: who.f.locator("[data-profile=alice]").count() == 1, 20)

with sync_playwright() as p:
    browser = p.chromium.launch()
    alice, bob = Person(browser, "alice"), Person(browser, "bob")
    alice.open("general")
    settings(alice)
    ok["Settings open from the menu, at the profile"] = alice.wait(lambda: title(alice, "Settings").count() == 1 and alice.page.url.endswith("/settings/profile") and field(alice, "Name").input_value() == "Alice Test", 20)
    ok["the username is shown, not changed"] = alice.f.locator("[data-testid=username]").inner_text() == "@alice"
    drawn(alice); alice.page.screenshot(path="/out/settings-profile.png")

    # Profile
    ok["nothing to save at first"] = button(alice, "Save").is_disabled()
    field(alice, "Name").fill(" ")
    ok["an empty name is refused"] = alice.wait(lambda: alice.f.get_by_text("Your name can’t be empty.").count() == 1, 5) and button(alice, "Save").is_disabled()
    field(alice, "Name").fill("Alice Q. Test"); field(alice, "About").fill(f"About **me** {MARK}")
    button(alice, "Save").click()
    ok["a new name and About are saved"] = alice.wait(lambda: me(alice).inner_text().find("Alice Q. Test") >= 0 and button(alice, "Save").is_disabled(), 20)
    ok["bob sees the new name"] = bob.wait(lambda: bob.row("Alice Q. Test").count() == 1, 30)
    bob.row("Alice Q. Test").click()
    button(bob, "Profile").click() if bob.wait(lambda: button(bob, "Profile").count() == 1, 10) and bob.f.locator("[data-profile=alice]").count() == 0 else None
    ok["and About, formatted"] = bob.wait(lambda: bob.f.locator("[data-profile=alice] strong", has_text="me").count() == 1 and bob.f.locator("[data-profile=alice]", has_text=MARK).count() == 1, 30)
    field(alice, "Name").fill("Alice Test"); field(alice, "About").fill("")
    button(alice, "Save").click()
    ok["and put back"] = bob.wait(lambda: bob.row("Alice Test").count() == 1 and bob.f.locator("[data-profile=alice]", has_text=MARK).count() == 0, 30)

    # Picture
    field(alice, "Picture file").set_input_files({"name": "me.png", "mimeType": "image/png", "buffer": png()})
    ok["a picture is uploaded and shown"] = alice.wait(lambda: picture(alice).count() == 1 and picture(alice).evaluate("i => i.naturalWidth > 0"), 40)
    ok["in the menu too"] = alice.wait(lambda: me(alice).locator("img").count() == 1, 20)
    ok["bob sees it"] = bob.wait(lambda: bob.f.locator("[data-profile=alice] img").count() == 1, 40)
    drawn(bob); bob.page.screenshot(path="/out/settings-bob-sees.png")
    alice.page.screenshot(path="/out/settings-picture.png")
    button(alice, "Remove").click()
    ok["removed: initials again"] = alice.wait(lambda: picture(alice).count() == 0 and button(alice, "Remove").count() == 0, 20) and bob.wait(lambda: bob.f.locator("[data-profile=alice] img").count() == 0, 40)

    # Account
    tab(alice, "Account").click()
    ok["the account: ID and address"] = alice.wait(lambda: on(alice, "account").get_by_text(ALICE).count() == 1 and on(alice, "account").get_by_text(re.compile("alice@")).count() == 1, 20)
    alice.page.screenshot(path="/out/settings-account.png")

    # Writing
    tab(alice, "Writing").click()
    combo(alice, "Send a message with").select_option("modifier")
    alice.page.wait_for_timeout(1000)
    app(alice, ""); alice.open("general")
    alice.box().fill(f"two {MARK}"); alice.box().press("Enter"); alice.box().type("lines")
    alice.page.wait_for_timeout(1500)
    ok["chosen Ctrl+Enter: Enter starts a line"] = alice.box().input_value() == f"two {MARK}\nlines" and alice.messages(f"two {MARK}").count() == 0
    alice.box().press("Control+Enter")
    ok["and Ctrl+Enter sends"] = bob.wait(lambda: True, 1) and alice.sees(f"two {MARK}") and alice.wait(lambda: alice.box().input_value() == "", 10)
    settings(alice, "Writing")
    ok["the choice outlives a reload"] = alice.wait(lambda: combo(alice, "Send a message with").input_value() == "modifier", 20)
    combo(alice, "Send a message with").select_option("enter")

    # Time
    tab(alice, "Time").click()
    alice.wait(lambda: combo(alice, "Time zone").count() == 1, 10)
    combo(alice, "Time zone").select_option("Asia/Tokyo")
    alice.wait(lambda: combo(alice, "Time format").is_enabled(), 15)
    combo(alice, "Time format").select_option("3")
    ok["a zone and 24 hours are saved"] = alice.wait(lambda: combo(alice, "Time format").is_enabled() and combo(alice, "Time zone").input_value() == "Asia/Tokyo" and combo(alice, "Time format").input_value() == "3", 20)
    switch(alice, False)
    ok["local time can be shown"] = switch(alice, True)
    drawn(alice); alice.page.screenshot(path="/out/settings-time.png")
    alice.open("general"); alice.send(f"tokyo {MARK}"); alice.sees(f"tokyo {MARK}")
    alice.wait(lambda: alice.f.get_by_text("Sending").count() == 0, 20)
    # The newest time shown beside a name (a message right after another shows none).
    now = datetime.datetime.now(ZoneInfo("Asia/Tokyo"))
    said = alice.f.locator("[data-testid=timeline]").inner_text()
    last = (re.findall(r"\n(\d\d):(\d\d)\n", said) or [("99", "99")])[-1]
    minutes = (now.hour * 60 + now.minute - int(last[0]) * 60 - int(last[1])) % 1440
    ok["times in the room are Tokyo's, in 24 hours"] = minutes <= 10 and not re.search(r"\d\d:\d\d\s?[AP]M", said)
    ok["bob sees alice's local time"] = bob.wait(lambda: bob.f.locator("[data-profile=alice]", has_text="Asia/Tokyo").count() == 1, 40)
    app(alice, "/settings/time")
    ok["the settings are read again after a reload"] = alice.wait(lambda: combo(alice, "Time zone").input_value() == "Asia/Tokyo", 20)
    switch(alice, False)
    combo(alice, "Time zone").select_option(""); alice.wait(lambda: combo(alice, "Time format").is_enabled(), 15)
    combo(alice, "Time format").select_option("1")
    ok["and put back"] = alice.wait(lambda: combo(alice, "Time zone").input_value() == "" and combo(alice, "Time format").input_value() == "1", 20) and bob.wait(lambda: bob.f.locator("[data-profile=alice]", has_text="Asia/Tokyo").count() == 0, 40)

    # Notifications, and the way from the webmail's Settings
    tab(alice, "Notifications").click()
    ok["the notification rules are a tab"] = alice.wait(lambda: alice.page.url.endswith("/notifications/settings") and combo(alice, "Mentions of you").count() == 1, 20)
    alice.page.screenshot(path="/out/settings-notifications.png")
    alice.page.goto(f"https://mail.{D}/en/settings", wait_until="load")
    entry = alice.page.get_by_role("button", name="Chat", exact=True).last
    alice.wait(lambda: entry.count() == 1, 40); entry.click()
    def pointer():
        return next((f.get_by_role("button", name="Open Chat settings") for f in alice.page.frames if "frame=slot" in f.url and f.get_by_role("button", name="Open Chat settings").count()), None)
    ok["the webmail's Settings has Chat"] = alice.wait(lambda: pointer() is not None, 40)
    alice.page.screenshot(path="/out/settings-webmail.png")
    if pointer(): pointer().click()
    ok["which leads to Chat's settings"] = alice.wait(lambda: "/apps/chat/settings" in alice.page.url and alice.find() and on(alice, "profile").count() == 1, 40)

    # Phone and dark
    phone = Person(browser, "alice", size=(390, 844), phone=True, path="/settings/profile")
    ok["phone: the profile fits"] = phone.wait(lambda: on(phone, "profile").count() == 1 and field(phone, "Name").count() == 1, 30) and fits(phone)
    drawn(phone); phone.page.screenshot(path="/out/settings-phone.png")
    tab(phone, "Time").tap()
    ok["phone: the other tabs are reached"] = phone.wait(lambda: combo(phone, "Time zone").count() == 1, 15) and fits(phone)
    phone.page.screenshot(path="/out/settings-phone-time.png")
    dark = Person(browser, "alice", scheme="dark", path="/settings/profile")
    dark.wait(lambda: on(dark, "profile").count() == 1, 30); drawn(dark); dark.page.screenshot(path="/out/settings-dark.png")
    browser.close()
finish()
