"""Message formatting in the Chat app: emphasis, wide tables, `svg` and `ansi` blocks, and
links to places in Chat (pills that open them). Run: sh tests/run_chat_talk.sh e2e_chat_format"""
import re, sys
from playwright.sync_api import sync_playwright
sys.path.insert(0, "/tests")
from chat_browser import BOB, D, MARK, Person, finish, ok

WEB = f"https://chat.{D}:8443"
COLUMNS = 24
TABLE = "\n".join(["|" + "|".join(f"column {i}" for i in range(COLUMNS)) + "|", "|" + "---|" * COLUMNS, "|" + "|".join(f"value {i}" for i in range(COLUMNS)) + "|"])
SVG = """```svg
<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 200 80" width="200" height="80" onload="alert(1)"><defs><linearGradient id="g"><stop offset="0" stop-color="#2563eb"/><stop offset="1" stop-color="#db2777"/></linearGradient></defs><rect width="200" height="80" rx="10" fill="url(#g)"/><text x="100" y="48" text-anchor="middle" font-size="22" fill="white">drawing</text><script>alert(1)</script></svg>
```"""
ANSI = "```ansi\n\x1b[1;32mgreen\x1b[0m plain \x1b[41;97m on red \x1b[0m\n┌──┐\n└──┘\n```"

def shown(who, selector): return who.f.locator(selector).last

with sync_playwright() as p:
    browser = p.chromium.launch()
    alice, bob = Person(browser, "alice"), Person(browser, "bob")
    alice.open("general"); bob.open("general")

    def say(text, mark):
        alice.send(f"{text}\n\n{mark} {MARK}" if "```" in text or text.startswith("|") else f"{text} {mark} {MARK}")
        found = bob.messages(f"{mark} {MARK}")
        assert bob.wait(lambda: found.count() >= 1, 30), mark
        return found.last

    first = say("snake_case_name stays, *this leans*", "emphasis")
    ok["only whole words lean"] = first.locator("em").all_inner_texts() == ["this leans"] and "snake_case_name" in first.inner_text()
    room = re.search(r"/apps/chat/r/([^/?#]+)", alice.page.url)
    ok["the room has its address"] = room is not None
    room, target = room[1], first.get_attribute("data-message")

    table = say(TABLE, "table")
    wide = table.locator(".chat-table")
    ok["a wide table scrolls inside its message"] = wide.evaluate("e => e.scrollWidth > e.clientWidth + 100") and bob.f.evaluate("() => document.documentElement.scrollWidth <= window.innerWidth + 1")

    drawing = say(SVG, "svg").locator("img[data-testid=drawing]")
    ok["an svg block is a picture"] = bob.wait(lambda: drawing.count() == 1 and drawing.evaluate("e => e.complete && e.naturalWidth === 200"), 15)
    art = say(ANSI, "ansi").locator("pre[data-testid=ansi]")
    ok["an ansi block is a terminal's screen"] = bob.wait(lambda: art.count() == 1 and "green plain  on red" in art.inner_text() and "[1;32m" not in art.inner_text(), 15)
    ok["on black, in colour"] = art.evaluate("e => [getComputedStyle(e).backgroundColor, getComputedStyle(e.querySelector('span')).color].join()") == "rgb(0, 0, 0),rgb(85, 255, 85)"
    bob.page.wait_for_timeout(1000); bob.page.screenshot(path="/out/format-blocks.png")

    # In another conversation, links to the room, to bob and to a message of the room.
    alice.open("Bob Test")
    alice.send(f"see {WEB}/chat/-/{room} and {WEB}/chat/-/user/{BOB} and {WEB}/chat/-/{room}/m/{target} or https://example.com/page places {MARK}")
    links = alice.messages(f"places {MARK}").last
    pills = links.locator("a.chat-pill")
    ok["links to places in Chat are pills with names"] = alice.wait(lambda: pills.count() == 3, 30) and [t.strip() for t in pills.all_inner_texts()][0] == "general" \
        and "Bob Test" in pills.nth(1).inner_text() and pills.nth(2).inner_text().strip() == "Message in #general"
    ok["other links stay addresses"] = links.locator("a:not(.chat-pill)", has_text="https://example.com/page").count() == 1
    alice.page.wait_for_timeout(1000); alice.page.screenshot(path="/out/format-pills.png")

    pills.nth(0).click()
    ok["a room's pill opens the room"] = alice.wait(lambda: alice.f.locator("h1", has_text="general").count() == 1, 15)
    alice.open("Bob Test")
    alice.messages(f"places {MARK}").last.locator("a.chat-pill").nth(2).click()
    wanted = alice.f.locator(f"[data-message='{target}']")
    ok["a message's pill opens the room at the message"] = alice.wait(lambda: alice.f.locator("h1", has_text="general").count() == 1 and wanted.count() == 1 and alice.in_view(wanted), 20) \
        and f"/m/{target}" in alice.page.url
    alice.page.screenshot(path="/out/format-jumped.png")
    # The same link in its own room moves within it.
    alice.send(f"back to {WEB}/chat/-/{room}/m/{target} here {MARK}")
    here = alice.messages(f"here {MARK}").last.locator("a.chat-pill")
    ok["in its own room a message's pill names the writer"] = alice.wait(lambda: here.count() == 1 and here.inner_text().strip() == "Message from Alice Test", 20)
    here.click()
    ok["and shows the message"] = alice.wait(lambda: alice.in_view(wanted), 10)
    alice.open("Bob Test")
    alice.messages(f"places {MARK}").last.locator("a.chat-pill").nth(1).click()
    ok["a person's pill opens the direct message"] = alice.wait(lambda: alice.f.locator("h1", has_text="Bob Test").count() == 1, 15)

    dark = Person(browser, "alice", scheme="dark", path=f"/r/{room}")
    ok["dark: the blocks are drawn"] = dark.wait(lambda: dark.f.locator("img[data-testid=drawing]").count() >= 1 and dark.f.locator("pre[data-testid=ansi]").count() >= 1, 30)
    dark.page.wait_for_timeout(1500); dark.page.screenshot(path="/out/format-dark.png")
    phone = Person(browser, "alice", size=(390, 844), phone=True, path=f"/r/{room}")
    ok["phone: the blocks are drawn"] = phone.wait(lambda: phone.f.locator("pre[data-testid=ansi]").count() >= 1, 30)
    phone.page.wait_for_timeout(1500)
    ok["phone: nothing overflows"] = phone.f.evaluate("() => document.documentElement.scrollWidth <= window.innerWidth + 1")
    phone.page.screenshot(path="/out/format-phone.png")
    browser.close()

finish()
