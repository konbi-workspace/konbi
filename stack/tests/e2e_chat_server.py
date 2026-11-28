"""Administration of bots, invite codes, server settings, the system pages, the event log
and jobs (M5), as bob, an owner for this check: a bot is made, given a permission and a
room, posts through its webhook and signs in with its key, loses both and is deleted; a
code is made and revoked; the message of the day, a logo, a blocked name and a neighbour
are set and taken back; the server's own account is read-only. Keys and webhook addresses
are never printed. run_chat_talk.sh runs it."""
import json, re, ssl, struct, sys, urllib.error, urllib.request, zlib
sys.path.insert(0, "/tests")
from chat_browser import *
from playwright.sync_api import sync_playwright

ROOM = "admin-check"
LOGIN, BOT = f"check-bot-{MARK}", f"Checkbot {MARK}"
NOTE, MOTD = f"check {MARK}", f"check motd {MARK}"
BLOCKED, NEIGHBOUR = f"check-blocked-{MARK}", f"check-neighbour-{MARK}.invalid"
SECTIONS = ["Rooms", "Roles", "Members", "Moderation", "Bots", "Invites", "Server", "System", "Events", "Jobs"]

def button(who, name): return who.f.get_by_role("button", name=name, exact=True)
def tab(where, name): return where.get_by_role("tab", name=name, exact=True)
def page_tab(who, name): return tab(who.f.get_by_role("tablist", name="Administration"), name)
def panel(who, name): return who.f.locator(f"aside[aria-label='{name}']")
def listing(who, label): return who.f.get_by_role("list", name=label, exact=True)
def line(who, label, text): return listing(who, label).get_by_role("listitem").filter(has_text=text)
def powers(who): return who.f.locator("[data-testid=powers]")
def field(where, name): return where.get_by_label(name, exact=True)
def press(where, name): where.get_by_role("button", name=name, exact=True).first.click()
def sure(who, name):
    found = who.page.get_by_role("button", name=name, exact=True)
    who.wait(lambda: found.count() == 1, 10); found.click()
def fits(who): return who.f.evaluate("() => document.documentElement.scrollWidth <= window.innerWidth + 1")
def drawn(who):
    """Icons beyond the app's own come a few seconds after a page loads."""
    return who.wait(lambda: who.f.evaluate("() => [...document.querySelectorAll('header button, aside button, [role=list] button')].every(b => b.textContent.trim() || b.querySelector('svg path'))"), 20)
def shot(who, name): drawn(who); who.page.screenshot(path=f"/out/{name}.png")
def button_in(where, name): return where.get_by_role("button", name=name, exact=True)
def secret(where, label): return where.locator("[data-testid=secret]").get_by_label(label, exact=True)
def credential(where, kind, name): return where.locator(f"[data-testid={kind}] [data-credential='{name}']")
def saved(button):
    """Nothing left to save, and no save under way."""
    return button.is_disabled() and button.get_attribute("aria-busy") != "true"
def powers_on(who):
    press(powers(who), "Turn on"); sure(who, "Turn on")
    return who.wait(lambda: powers(who).get_attribute("data-on") == "true", 30)

def post(url, body, key=None):
    """The status of a JSON call to the Chat server from outside the app."""
    headers = {"Content-Type": "application/json", "Connect-Protocol-Version": "1"}
    if key: headers["Authorization"] = f"Bearer {key}"
    request = urllib.request.Request(url, json.dumps(body).encode(), headers)
    try:
        with urllib.request.urlopen(request, timeout=20, context=ssl._create_unverified_context()) as answer: return answer.status, answer.read()
    except urllib.error.HTTPError as e: return e.code, b""
    except Exception as e:
        print("call failed:", type(e).__name__); return 0, b""
def inside(url): return "http://chatto:4000/" + url.split("/", 3)[3]
def signs_in(key): return post("http://chatto:4000/api/connect/chatto.api.v1.ViewerService/GetViewer", {}, key)

def png(size=64, colour=(30, 110, 200)):
    def chunk(kind, data): return struct.pack(">I", len(data)) + kind + data + struct.pack(">I", zlib.crc32(kind + data))
    rows = (b"\x00" + bytes(colour) * size) * size
    return b"\x89PNG\r\n\x1a\n" + chunk(b"IHDR", struct.pack(">IIBBBBB", size, size, 8, 2, 0, 0, 0)) + chunk(b"IDAT", zlib.compress(rows)) + chunk(b"IEND", b"")

with sync_playwright() as p:
    browser = p.chromium.launch()
    try:
        alice = Person(browser, "alice")
        ok["the room is ready and bob an owner"] = ask(alice.page, "server_on")
        bob = Person(browser, "bob", path="/admin")
        ok["powers on"] = bob.wait(lambda: "powers are off" in powers(bob).inner_text(), 30) and powers_on(bob)
        tabs = bob.f.get_by_role("tablist", name="Administration").get_by_role("tab")
        ok["an owner's sections"] = bob.wait(lambda: [t.strip() for t in tabs.all_inner_texts()] == SECTIONS, 30)

        # ---- a bot ----
        page_tab(bob, "Bots").click()
        bob.wait(lambda: button(bob, "New bot").count() == 1, 20); button(bob, "New bot").click()
        new = panel(bob, "New bot")
        field(new, "Name").fill(BOT); field(new, "Username").fill(LOGIN); press(new, "Create bot")
        ok["a bot is made, its key shown"] = bob.wait(lambda: secret(new, "API key").count() == 1 and line(bob, "Bots", BOT).count() == 1, 30)
        first = secret(new, "API key").input_value()
        status, answer = signs_in(first)
        ok["the key signs in as the bot"] = status == 200 and LOGIN.encode() in answer
        press(new, "Open the bot")
        bot = panel(bob, "Bot")
        ok["its owner is bob"] = bob.wait(lambda: "Bob" in bot.inner_text() and field(bot, "Name").input_value() == BOT, 30)
        field(bot, "Name").fill(f"{BOT} two"); press(bot, "Save")
        ok["renamed"] = bob.wait(lambda: line(bob, "Bots", f"{BOT} two").count() == 1, 30)
        shot(bob, "bot")

        tab(bot, "Permissions").click()
        bob.wait(lambda: field(bot, "Where").count() == 1, 30)
        field(bot, "Where").select_option(label=f"Room: #{ROOM}")
        post_messages = bot.locator("[data-permission='message.post'] select")
        bob.wait(lambda: post_messages.count() == 1, 20); post_messages.select_option("allow")
        ok["it may post in one room"] = bob.wait(lambda: post_messages.input_value() == "allow" and post_messages.is_enabled(), 30)
        page_tab(bob, "Rooms").click()
        entry = bob.f.locator("section[data-group] [role=listitem]").filter(has_text=ROOM)
        bob.wait(lambda: entry.count() >= 1, 20); entry.first.click()
        settings = panel(bob, "Room settings")
        bob.wait(lambda: settings.get_by_label("Add someone").count() == 1, 20)
        settings.get_by_label("Add someone").fill(LOGIN)
        found = settings.locator(f"[data-testid=found] [data-member='{LOGIN}']")
        bob.wait(lambda: found.count() == 1, 20); press(found, "Add")
        ok["and is added to it"] = bob.wait(lambda: settings.locator(f"[data-testid=members] [data-member='{LOGIN}']").count() == 1, 30)

        page_tab(bob, "Bots").click()
        bob.wait(lambda: line(bob, "Bots", f"{BOT} two").count() == 1, 20); line(bob, "Bots", f"{BOT} two").click()
        bob.wait(lambda: tab(bot, "Webhooks").count() == 1, 20); tab(bot, "Webhooks").click()
        field(bot, "New webhook").fill("reports"); press(bot, "Create")
        ok["a webhook is made, its address shown"] = bob.wait(lambda: secret(bot, "Webhook address").count() == 1 and credential(bot, "webhooks", "reports").count() == 1, 30)
        hook = secret(bot, "Webhook address").input_value()
        ids = json.loads(post("http://chatto:4000/api/connect/chatto.api.v1.RoomDirectoryService/ListRooms", {}, first)[1] or b"{}")
        def find(value):
            if isinstance(value, dict):
                if value.get("name") == ROOM and value.get("id"): return value["id"]
                value = list(value.values())
            if isinstance(value, list):
                for item in value:
                    got = find(item)
                    if got: return got
        room_id = find(ids)
        status = post(inside(hook), {"text": f"posted by the hook {MARK}", "room_id": room_id})[0]
        ok["it posts as the bot"] = 200 <= status < 300
        alice.wait(lambda: alice.row(ROOM).count() == 1, 40); alice.open(ROOM)
        ok["alice reads it"] = alice.sees(f"posted by the hook {MARK}", 30)

        outgoing = bot.locator("[data-testid=outgoing]")
        field(bot, "Webhook name").fill("alerts"); field(bot, "Address to call").fill("https://hooks.check.invalid/chat"); press(bot, "Add webhook")
        ok["an outgoing webhook, with its secret"] = bob.wait(lambda: secret(bot, "Signing secret").count() == 1 and credential(bot, "outgoing", "alerts").count() == 1, 30)
        switch = bot.get_by_role("switch", name="Send to alerts", exact=True)
        switch.click()
        ok["it is switched off"] = bob.wait(lambda: switch.get_attribute("aria-checked") == "false" and switch.is_enabled(), 30)
        press(bot, "Remove alerts"); sure(bob, "Remove")
        ok["and removed"] = bob.wait(lambda: credential(bot, "outgoing", "alerts").count() == 0 and outgoing.count() == 1, 30)
        press(bot, "Revoke reports"); sure(bob, "Revoke")
        ok["the webhook is revoked"] = bob.wait(lambda: credential(bot, "webhooks", "reports").count() == 0, 30)
        ok["and posts no more"] = post(inside(hook), {"text": "too late", "room_id": room_id})[0] >= 400

        tab(bot, "Keys").click()
        bob.wait(lambda: field(bot, "New key").count() == 1, 20)
        field(bot, "New key").fill("second"); press(bot, "Create")
        ok["a second key"] = bob.wait(lambda: secret(bot, "API key").count() == 1 and credential(bot, "keys", "second").count() == 1, 30)
        second = secret(bot, "API key").input_value()
        ok["which works"] = signs_in(second)[0] == 200
        press(bot, "Revoke default"); sure(bob, "Revoke")
        ok["the first is revoked"] = bob.wait(lambda: credential(bot, "keys", "default").count() == 0, 30)
        ok["and signs in no more"] = signs_in(first)[0] == 401 and signs_in(second)[0] == 200
        tab(bot, "Bot").click()
        bob.wait(lambda: button_in(bot, "Delete bot").count() == 1, 20); press(bot, "Delete bot"); sure(bob, "Delete")
        ok["the bot is deleted"] = bob.wait(lambda: bob.f.get_by_text(f"{BOT} two").count() == 0 and panel(bob, "Bot").count() == 0, 30)
        ok["its key with it"] = signs_in(second)[0] == 401

        # ---- an invite code ----
        page_tab(bob, "Invites").click()
        bob.wait(lambda: button(bob, "New code").count() == 1, 20)
        ok["it says signing up is off"] = bob.f.get_by_text("Signing up by e-mail is off").count() == 1
        button(bob, "New code").click()
        new = panel(bob, "New code")
        field(new, "Note").fill(NOTE); press(new, "Create code")
        ok["a code is made"] = bob.wait(lambda: secret(new, "Invite code").count() == 1 and line(bob, "Invite codes", NOTE).count() == 1, 30)
        row = line(bob, "Invite codes", NOTE)
        ok["active, until a time, by bob"] = bob.wait(lambda: "Active" in row.inner_text() and "until " in row.inner_text() and "by Bob" in row.inner_text(), 20)
        shot(bob, "invites")
        row.get_by_role("button", name="Revoke ").click(); sure(bob, "Revoke")
        ok["revoked"] = bob.wait(lambda: "Revoked" in row.inner_text() and row.get_by_role("button").count() == 0, 30)

        # ---- the server ----
        page_tab(bob, "Server").click()
        bob.wait(lambda: field(bob.f, "Message of the day").count() == 1, 30)
        motd = field(bob.f, "Message of the day")
        before = motd.input_value()
        motd.fill(MOTD); press(bob.f, "Save")
        ok["the message of the day is saved"] = bob.wait(lambda: motd.input_value() == MOTD and saved(button(bob, "Save")), 30)
        motd.fill(before); press(bob.f, "Save")
        ok["and put back"] = bob.wait(lambda: motd.input_value() == before and saved(button(bob, "Save")), 30)
        shot(bob, "server")
        logo = bob.f.locator("[data-picture=Logo]")
        if button_in(logo, "Remove logo").count() == 0:
            logo.get_by_label("Logo file").set_input_files({"name": "logo.png", "mimeType": "image/png", "buffer": png()})
            ok["a logo is uploaded and shown"] = bob.wait(lambda: logo.get_by_role("img", name="Logo", exact=True).evaluate("i => i.naturalWidth > 0") and button_in(logo, "Remove logo").count() == 1, 40)
            shot(bob, "server-logo")
            press(logo, "Remove logo")
            ok["and removed"] = bob.wait(lambda: logo.get_by_role("img", name="No logo").count() == 1, 30)
        names = field(bob.f, "Blocked usernames")
        bob.wait(lambda: names.count() == 1, 20)
        kept = names.input_value()
        names.fill(f"{kept}\n{BLOCKED}"); press(bob.f, "Save names")
        ok["a name is blocked"] = bob.wait(lambda: BLOCKED in names.input_value() and saved(button(bob, "Save names")), 30)
        names.fill(kept); press(bob.f, "Save names")
        ok["and freed"] = bob.wait(lambda: BLOCKED not in names.input_value() and saved(button(bob, "Save names")), 30)
        ok["connected apps are listed"] = bob.f.locator("[data-testid=apps]").count() == 1
        field(bob.f, "Add a server").fill("not a server")
        ok["an address is checked"] = button(bob, "Add").is_disabled()
        field(bob.f, "Add a server").fill(NEIGHBOUR); press(bob.f, "Add")
        near = bob.f.locator("[data-testid=neighbours]")
        ok["a neighbour is added"] = bob.wait(lambda: f"https://{NEIGHBOUR}" in near.inner_text(), 30)
        button(bob, f"Remove https://{NEIGHBOUR}").click(); sure(bob, "Remove")
        ok["and removed"] = bob.wait(lambda: NEIGHBOUR not in near.inner_text(), 30)

        # ---- the system ----
        page_tab(bob, "System").click()
        ok["checks and numbers"] = bob.wait(lambda: line(bob, "Checks", "Message store").count() == 1 and "Connected" in line(bob, "Checks", "Message store").inner_text() and bob.f.get_by_text("In numbers").count() == 1, 40)
        print("CHECKS", [t.replace("\n", ": ") for t in listing(bob, "Checks").get_by_role("listitem").all_inner_texts()])
        shot(bob, "system")
        bob.f.get_by_role("heading", name="Background workers").scroll_into_view_if_needed(); shot(bob, "system-workers")

        # ---- events ----
        page_tab(bob, "Events").click()
        events = listing(bob, "Events").get_by_role("listitem")
        ok["events, newest first"] = bob.wait(lambda: events.count() >= 20, 40)
        button(bob, "Show more").click()
        ok["and older ones"] = bob.wait(lambda: events.count() > 50, 30)
        kinds = field(bob.f, "Kind of event")
        wanted = bob.wait(lambda: kinds.locator("option", has_text="Bot").count() >= 1, 20) and kinds.locator("option").all_inner_texts()
        created = next((k for k in wanted or [] if "bot" in k.lower() and "creat" in k.lower()), None) or next(k for k in wanted if "creat" in k.lower())
        print("KIND", created)
        kinds.select_option(label=created)
        ok["one kind only"] = bob.wait(lambda: events.count() >= 1 and all(t.split("\n")[0].strip() == created for t in events.all_inner_texts()), 40)
        events.first.click()
        event = panel(bob, "Event")
        ok["one event, with its content"] = bob.wait(lambda: event.locator("[data-testid=payload]").count() == 1 and event.locator("[data-testid=payload]").inner_text().startswith("{"), 30)
        shot(bob, "events")
        kinds.select_option(label="All events")
        press(bob.f, "By one person")
        bob.f.get_by_label("Who did it").fill("Alice")
        who = bob.f.locator("[data-testid=found] [data-member=alice]")
        bob.wait(lambda: who.count() == 1, 20); press(who, "Choose")
        ok["by one person"] = bob.wait(lambda: events.count() >= 1 and all("Alice" in t for t in events.all_inner_texts()), 40)

        # ---- jobs ----
        page_tab(bob, "Jobs").click()
        jobs = listing(bob, "Jobs").get_by_role("listitem")
        ok["jobs"] = bob.wait(lambda: jobs.count() >= 1, 40)
        jobs.first.click()
        job = panel(bob, "Job")
        ok["one job"] = bob.wait(lambda: "State" in job.inner_text() and "Tries" in job.inner_text(), 30)
        shot(bob, "jobs")
        field(bob.f, "Which jobs").select_option(label="Failed")
        ok["the failed ones alone"] = bob.wait(lambda: bob.f.get_by_text("No such jobs").count() == 1 or (jobs.count() >= 1 and all("attempt" in t for t in jobs.all_inner_texts())), 30)

        # ---- the server's own account ----
        page_tab(bob, "Members").click()
        bob.wait(lambda: bob.f.get_by_label("Search members").count() == 1, 20); bob.f.get_by_label("Search members").fill("konbi-service")
        own = line(bob, "Members", "konbi service")
        bob.wait(lambda: listing(bob, "Members").get_by_role("listitem").count() == 1 and own.count() == 1, 30); own.click()
        account = panel(bob, "Account")
        ok["the server's own account can't be changed"] = bob.wait(lambda: account.get_by_text("belongs to the server itself").count() == 1 and account.get_by_role("switch").first.is_disabled(), 30) and account.get_by_role("button", name="Deactivate").count() == 0

        # ---- dark and a phone ----
        dark = Person(browser, "bob", scheme="dark", path="/admin/server")
        ok["dark: the server"] = dark.wait(lambda: field(dark.f, "Message of the day").count() == 1, 40); shot(dark, "server-dark")
        page_tab(dark, "System").click(); dark.wait(lambda: listing(dark, "Checks").count() == 1, 40); shot(dark, "system-dark")
        phone = Person(browser, "bob", size=(390, 844), phone=True, path="/admin/server")
        ok["phone: the server fits"] = phone.wait(lambda: field(phone.f, "Message of the day").count() == 1, 40) and fits(phone)
        ok["phone: the chosen tab is in sight"] = phone.wait(lambda: (lambda b: b is not None and b["x"] >= 0 and b["x"] + b["width"] <= 391)(page_tab(phone, "Server").bounding_box()), 10)
        shot(phone, "server-phone")
        for name, label in (("System", "Checks"), ("Events", "Events"), ("Jobs", "Jobs")):
            page_tab(phone, name).tap()
            ok[f"phone: {name.lower()} fits"] = phone.wait(lambda: listing(phone, label).get_by_role("listitem").count() >= 1, 40) and fits(phone)
            shot(phone, f"{name.lower()}-phone")
        jobs_phone = listing(phone, "Jobs").get_by_role("listitem")
        jobs_phone.first.tap()
        ok["phone: a job takes the list's place, and fits"] = phone.wait(lambda: "State" in panel(phone, "Job").inner_text() and listing(phone, "Jobs").count() == 0, 30) and fits(phone)

        press(powers(bob), "Turn off")
        ok["powers off: tabs and lists go"] = bob.wait(lambda: bob.f.get_by_role("tablist", name="Administration").count() == 0 and bob.f.get_by_role("list", name="Jobs").count() == 0, 30)
    except Exception as e:
        # Playwright quotes what it found: keys and webhook addresses stay out of the log.
        ok["the check ran to its end"] = False; print("STOPPED", re.sub(r"cht_[\w.-]+", "cht_…", str(e))[:600])
        for n, c in enumerate(browser.contexts):
            for page in c.pages: page.screenshot(path=f"/out/server-broken-{n}.png")
    finish()
