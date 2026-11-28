"""The Chat app beside Chatto's own web app (SPEC 16): bob writes in the app, alice reads in
Chatto's client (signed in through Authelia), and the other way round.
Run: sh tests/run_chat_talk.sh e2e_chat_interop"""
import os, re, sys, time
from playwright.sync_api import sync_playwright
sys.path.insert(0, "/tests")
from chat_browser import D, MARK, Person, finish, ok, until
PASSWORD = os.environ["TEST_USER_PASSWORD"]

CHAT = f"https://chat.{D}:8443"

def chattos_own(browser, user):
    """Chatto's sign-in page -> konbi -> Authelia -> back."""
    context = browser.new_context(viewport={"width": 1440, "height": 900}); page = context.new_page()
    page.goto(f"{CHAT}/login", wait_until="networkidle")
    page.locator("a, button").filter(has_text="konbi").first.click()
    page.wait_for_url(f"https://auth.{D}/**", timeout=30000); page.wait_for_load_state("networkidle")
    page.fill("#username-textfield", user); page.fill("#password-textfield", PASSWORD); page.click("#sign-in-button")
    end = time.time() + 30
    while time.time() < end and not page.url.startswith(CHAT):
        page.wait_for_timeout(1000)
        accept = page.locator("#openid-consent-accept, button:has-text('Accept')")
        if accept.count(): accept.first.click()
    page.wait_for_timeout(3000)
    return page

with sync_playwright() as p:
    browser = p.chromium.launch()
    bob = Person(browser, "bob"); bob.open("general")
    room = re.search(r"/apps/chat/r/([^/?#]+)", bob.page.url)[1]

    alice = chattos_own(browser, "alice")
    ok["Chatto's own client signs alice in"] = alice.url.startswith(CHAT)
    alice.goto(f"{CHAT}/chat/-/{room}", wait_until="load"); alice.wait_for_timeout(4000)
    text = f"from the app {MARK}"
    bob.send(f"**strong** __lined__ {text}")
    theirs = alice.get_by_text(text)
    ok["a message of the app arrives in Chatto's client"] = until(alice, lambda: theirs.count() >= 1, 30)
    ok["formatted the same"] = alice.locator("strong", has_text="strong").count() >= 1 and alice.locator("u", has_text="lined").count() >= 1
    bob.f.locator("section input[aria-label='Choose files']").set_input_files([{"name": f"{MARK}.txt", "mimeType": "text/plain", "buffer": b"both read this"}])
    bob.send(f"a file {MARK}")
    ok["a file of the app arrives"] = until(alice, lambda: alice.get_by_text(f"{MARK}.txt").count() >= 1, 40)
    alice.screenshot(path="/out/interop-chatto.png")

    editor = alice.locator(".cm-content, [contenteditable=true], textarea").last
    editor.click(); alice.keyboard.type(f"from Chatto's client {MARK} see {CHAT}/chat/-/{room} _leaning_ done"); alice.keyboard.press("Enter")
    got = bob.messages(f"from Chatto's client {MARK}")
    ok["a message of Chatto's client arrives in the app"] = bob.wait(lambda: got.count() == 1, 30)
    ok["formatted, its link to a room a pill"] = bob.wait(lambda: got.locator("em", has_text="leaning").count() == 1 and got.locator("a.chat-pill", has_text="general").count() == 1, 15)
    bob.page.wait_for_timeout(1000); bob.page.screenshot(path="/out/interop-app.png")
    browser.close()

finish()
